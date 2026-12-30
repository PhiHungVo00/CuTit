import { readFileSync } from 'node:fs';
import {
  GatewayAppChannelSchema,
  GatewayAppVersionsConfigSchema,
  type AppVersionsAdmin,
  type AppVersionsConfig,
  type AppVersionsOverrides,
  type AppVersionsUpdate,
  type GatewayAppVersionsConfig,
  type GatewayAppChannel
} from '@vietlearning/contracts/api';

export interface AppVersionStore {
  get(): GatewayAppVersionsConfig;
}

export const EMPTY_CHANNEL = {
  latestBuild: 0,
  latestVersion: '0.0.0',
  minBuild: 0,
  minBuildEnforceAt: null,
  notes: null,
  downloadUrl: null,
  apkFile: null
} as const;

export const EMPTY_APP_VERSIONS: AppVersionsConfig = {
  web: { ...EMPTY_CHANNEL },
  play: { ...EMPTY_CHANNEL },
  apk: { ...EMPTY_CHANNEL }
};

function channelState(ch: GatewayAppVersionsConfig['web']) {
  return {
    latestBuild: ch.latestBuild,
    latestVersion: ch.latestVersion,
    minBuild: ch.minBuild,
    notes: ch.notes
  };
}

/** An owner override must not immediately strand an APK client without an
 * actual file receipt in the already validated deployment manifest. A landing
 * page alone is not proof that the requested newer package exists. In
 * particular, the paired legacy/RN release deliberately has null apkFile; keep
 * the deployed file's own minimum/grace and do not raise it from Admin.
 * This checks configuration, not network reachability or package signatures.
 */
function hasUpdateDestination(channel: GatewayAppChannel, base: GatewayAppVersionsConfig['web']): boolean {
  // Web refresh and Play's native store use their own distribution paths.
  if (channel === 'web' || channel === 'play') return true;
  const asset = base.apkFile;
  if (!asset || !Number.isSafeInteger(asset.sizeBytes) || asset.sizeBytes < 1 || asset.sizeBytes > 200_000_000 ||
    !/^[a-f0-9]{64}$/.test(asset.sha256) || /[\s\\\x00-\x1f\x7f]/.test(asset.url)) return false;
  try {
    const url = new URL(asset.url);
    // loadFile has already enforced APK_DOWNLOAD_HOSTS. Do not create a new
    // allowlist or bypass it; additionally reject credentials/ambiguous URLs.
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.hash) return false;
  } catch { return false; }
  if (channel === 'apk') return true;
  // The RN production updater independently accepts only this canonical
  // immutable receipt and verifies actual hash/package/signer/version natively.
  const version = /^(0|[1-9]\d*)\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(base.latestVersion);
  return Boolean(version && Number.isSafeInteger(base.latestBuild) && base.latestBuild > 0 && base.latestBuild <= 2_000_000_000 &&
    base.latestBuild === Number(version[1]) * 1_000_000 + Number(version[2]) * 1000 + Number(version[3]) &&
    asset.url === `https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${base.latestVersion}/becutit-rn-${base.latestVersion}.apk`);
}

/**
 * Áp đè cấu hình quản trị lên `app-versions.json`:
 * - `minBuild` luôn bị kẹp trong `[file.minBuild, file.latestBuild]` (không hạ dưới tệp và không vượt `latestBuild`).
 * - Khi owner nâng `minBuild` cao hơn tệp, chỉ ép ngay nếu kênh có đường phát hành hợp lệ.
 * - Nếu tệp APK biến mất, ghi đè cũ vẫn nằm trong DB nhưng không chặn vượt mức/grace gốc của tệp.
 * - `notes` đè lên ghi chú trong tệp nếu có; không có thì giữ tệp.
 */
export function applyAppVersionOverrides(file: GatewayAppVersionsConfig, overrides?: AppVersionsOverrides): GatewayAppVersionsConfig {
  if (!overrides) return file;
  const next = { ...file };
  for (const ch of GatewayAppChannelSchema.options) {
    const over = overrides[ch];
    const base = file[ch];
    if (!over || !base) continue;
    const desired = over.minBuild === undefined
      ? base.minBuild
      : Math.min(base.latestBuild, Math.max(base.minBuild, over.minBuild));
    const minBuild = desired > base.minBuild && !hasUpdateDestination(ch, base) ? base.minBuild : desired;
    next[ch] = {
      ...base,
      minBuild,
      minBuildEnforceAt: minBuild > base.minBuild ? null : base.minBuildEnforceAt,
      notes: over.notes ?? base.notes
    };
  }
  return next;
}

export function findInvalidAppVersionUpdate(file: GatewayAppVersionsConfig, update: AppVersionsUpdate): string | undefined {
  for (const ch of GatewayAppChannelSchema.options) {
    const patch = update[ch];
    if (!patch) continue;
    const base = file[ch];
    if (!base) {
      if (typeof patch.minBuild === 'number') return `appVersions.${ch}.minBuild`;
      if (patch.notes !== undefined && patch.notes !== null) return `appVersions.${ch}.notes`;
      continue;
    }
    const minBuild = patch.minBuild;
    if (typeof minBuild === 'number' && (minBuild < base.minBuild || minBuild > base.latestBuild ||
      (minBuild > base.minBuild && !hasUpdateDestination(ch, base)))) {
      return `appVersions.${ch}.minBuild`;
    }
  }
  return undefined;
}

export function buildAppVersionsAdmin(file: GatewayAppVersionsConfig, overrides?: AppVersionsOverrides): AppVersionsAdmin {
  const effective = applyAppVersionOverrides(file, overrides);
  return {
    file: {
      web: channelState(file.web),
      play: channelState(file.play),
      apk: channelState(file.apk),
      ...(file.rn ? { rn: channelState(file.rn) } : {})
    },
    effective: {
      web: channelState(effective.web),
      play: channelState(effective.play),
      apk: channelState(effective.apk),
      ...(effective.rn ? { rn: channelState(effective.rn) } : {})
    },
    overrides: overrides ?? {}
  };
}

export interface AppVersionStoreOptions {
  file: string;
  /** Đọc lại tệp khi đã quá chừng này ms kể từ lần đọc trước (0 = mỗi lần get()) */
  ttlMs: number;
  /** Host được phép cho apkFile.url (APK_DOWNLOAD_HOSTS) */
  apkHosts: string[];
  log?: { error: (...args: unknown[]) => void };
  now?: () => number;
}

/** Đọc + kiểm tệp: JSON hợp lệ, đúng schema Zod (contract) và host của apkFile nằm trong danh sách cho phép */
function loadFile(file: string, apkHosts: string[]): GatewayAppVersionsConfig {
  const cfg = GatewayAppVersionsConfigSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  for (const ch of ['apk', 'rn'] as const) {
    const apk = cfg[ch]?.apkFile;
    if (apk) {
      const host = new URL(apk.url).hostname.toLowerCase();
      if (!apkHosts.includes(host)) {
        throw new Error(`${ch}.apkFile.url: host "${host}" không nằm trong APK_DOWNLOAD_HOSTS`);
      }
    }
  }
  return cfg;
}

/**
 * Cấu hình phiên bản app (spec 5.3). Lúc tạo: đọc đồng bộ, sai ⇒ ném (Gateway không khởi động).
 * Sau đó: đọc lại khi quá TTL; sai ⇒ giữ bản tốt gần nhất + log lỗi (sửa tệp nhầm không làm sập Gateway đang chạy).
 */
export function createAppVersionStore(opts: AppVersionStoreOptions): AppVersionStore {
  const now = opts.now ?? Date.now;
  const hosts = opts.apkHosts.map((h) => h.toLowerCase());
  let current = loadFile(opts.file, hosts);
  let loadedAt = now();
  return {
    get() {
      if (now() - loadedAt >= opts.ttlMs) {
        // Đặt mốc trước khi đọc: tệp hỏng không bị đọc lại ở mọi request trong cùng TTL
        loadedAt = now();
        try {
          current = loadFile(opts.file, hosts);
        } catch (err) {
          opts.log?.error({ err, file: opts.file }, 'app-versions.json lỗi: giữ cấu hình tốt gần nhất');
        }
      }
      return current;
    }
  };
}
