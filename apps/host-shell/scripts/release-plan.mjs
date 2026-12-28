/**
 * Tính phiên bản kế tiếp và ghi app-versions.json cho luồng tự phát hành (.github/workflows/phat-hanh.yml).
 *   node scripts/release-plan.mjs plan --live <app-versions.json đang chạy>      -> in phiên bản, ghi vào package.json
 *   node scripts/release-plan.mjs metadata --live <…> --manifest <apk-release.json> --out <…>
 * minBuild luôn giữ nguyên: ép cập nhật là việc người làm, không tự động.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { versionToBuild } from './version.mjs';

/** Số lớn hơn giữa package.json và (bản đang phát hành + 1) */
export function nextVersion(pkgVersion, liveVersion) {
  if (versionToBuild(pkgVersion) > versionToBuild(liveVersion)) return pkgVersion;
  let [x, y, z] = liveVersion.split('.').map(Number);
  if (++z > 999) [y, z] = [y + 1, 0];
  if (y > 999) [x, y] = [x + 1, 0];
  const next = `${x}.${y}.${z}`;
  versionToBuild(next);
  return next;
}

export function nextMetadata(live, manifest) {
  const latestBuild = versionToBuild(manifest.version);
  if (latestBuild <= live.apk.latestBuild) throw new Error(`Phiên bản ${manifest.version} không mới hơn bản đang phát hành.`);
  const common = { latestBuild, latestVersion: manifest.version, notes: null };
  return {
    ...live,
    web: { ...live.web, ...common },
    apk: {
      ...live.apk,
      ...common,
      downloadUrl: new URL('/tai-apk', manifest.url).href,
      apkFile: { url: manifest.url, sha256: manifest.sha256, sizeBytes: manifest.bytes }
    }
  };
}


const LANDING = 'https://becutit.me/tai-apk';
const CERT = 'a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d';
const hash = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const boundedBytes = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max;
const version = (v) => {
  if (typeof v !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)) throw new Error('RN: sai version');
  const build = versionToBuild(v);
  if (build < 1) throw new Error('RN: version phải dương');
  return build;
};
const rnUrl = (v) => `https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${v}/becutit-rn-${v}.apk`;
const legacyUrl = (v) => `https://becutit.me/apk/becutit-${v}.apk`;

/** Chỉ hai receipt đã duyệt mới bật chế độ RN. Không chấp nhận receipt candidate, URL tùy ý hoặc fixture. */
export function validateReleasePair(rn, legacy) {
  const build = version(rn?.version);
  const oldBuild = version(legacy?.version);
  if (rn.kind !== 'rn-release' || rn.applicationId !== 'vn.edu.uit.becutit' ||
      rn.releaseProfile !== 'production' || rn.build !== build ||
      rn.signerSha256 !== CERT || rn.targetSdk !== 36 || rn.minAndroid !== '7.0' ||
      !Array.isArray(rn.abis) || rn.abis.length !== 2 || !rn.abis.includes('arm64-v8a') || !rn.abis.includes('x86_64') ||
      !/^[a-f0-9]{40}$/.test(rn.sourceCommit ?? '') || !hash(rn.sha256) ||
      !boundedBytes(rn.bytes, 2_147_483_647) || rn.url !== rnUrl(rn.version)) throw new Error('RN: receipt không hợp lệ');
  if (legacy.minAndroid !== '6.0' || !hash(legacy.sha256) || !boundedBytes(legacy.bytes, 25*1024*1024) ||
      legacy.url !== legacyUrl(legacy.version) || oldBuild >= build) throw new Error('RN: receipt APK Android 6 không hợp lệ');
  return { rn, legacy };
}

export function pairedRn(live) {
  const a = live?.apk, r = live?.rn;
  if (!a || !r || a.apkFile !== null || r.apkFile !== null || a.downloadUrl !== LANDING || r.downloadUrl !== LANDING ||
      a.latestBuild !== r.latestBuild || a.latestVersion !== r.latestVersion) return false;
  try { return version(a.latestVersion) === a.latestBuild; } catch { return false; }
}

const defaultRn = new URL('../../landing/rn-release.json', import.meta.url);
const defaultLegacy = new URL('../../landing/legacy-apk-release.json', import.meta.url);
export function releaseMode(live, rnFile = defaultRn, legacyFile = defaultLegacy) {
  const hasRn = existsSync(rnFile), hasLegacy = existsSync(legacyFile);
  if (!hasRn && !hasLegacy) {
    // Không được quay về Capacitor khi hai kênh công khai đã chuyển sang RN.
    if (pairedRn(live)) throw new Error('RN: không được bỏ receipt sau cutover');
    return { mode: 'legacy' };
  }
  if (!hasRn || !hasLegacy) throw new Error('RN: cần đủ hai receipt đã duyệt');
  const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const pair = validateReleasePair(json(rnFile), json(legacyFile));
  const r = pair.rn, a = live.apk;
  if (pairedRn(live)) {
    if (r.build < a.latestBuild) throw new Error('RN: không được lùi số build');
  } else {
    // Lần đầu phải đúng APK cũ đang công khai (giữ Android 6), và RN mới hơn cả hai kênh.
    const old = pair.legacy, f = a.apkFile;
    if (!f || a.latestVersion !== old.version || a.latestBuild !== version(old.version) ||
        f.url !== old.url || f.sha256 !== old.sha256 || f.sizeBytes !== old.bytes ||
        r.build <= Math.max(a.latestBuild, live.rn?.latestBuild ?? 0)) throw new Error('RN: APK cũ hoặc số build không khớp bản đang chạy');
  }
  return { mode: 'rn', ...pair };
}

export function rnMetadata(live, pair, webVersion) {
  const { rn } = validateReleasePair(pair.rn, pair.legacy);
  const webBuild = version(webVersion);
  if (webBuild <= live.web.latestBuild || rn.build < Math.max(live.apk.latestBuild, live.rn?.latestBuild ?? 0))
    throw new Error('RN: phiên bản web hoặc native lùi');
  const common = { latestBuild: rn.build, latestVersion: rn.version, downloadUrl: LANDING, apkFile: null };
  return {
    ...live,
    web: { ...live.web, latestVersion: webVersion, latestBuild: webBuild, notes: null },
    apk: { ...live.apk, ...common },
    rn: { minBuild: 0, minBuildEnforceAt: null, notes: null, ...live.rn, ...common }
  };
}

/** API của GitHub Release phải xác nhận đúng asset bất biến và digest trước khi dùng receipt. */
export function verifyImmutableRelease(rn, release) {
  const assets = release?.assets;
  if (release?.tag_name !== `rn-v${rn.version}` || release.draft !== false ||
    release.prerelease !== false || release.immutable !== true || !Array.isArray(assets)) throw new Error('RN: Release chưa bất biến');
  const matches = assets.filter(a => a?.name === `becutit-rn-${rn.version}.apk`);
  const asset = matches[0];
  if (matches.length !== 1 || asset.browser_download_url !== rn.url || asset.size !== rn.bytes ||
      asset.digest !== `sha256:${rn.sha256}` || asset.state !== 'uploaded') throw new Error('RN: asset Release khác receipt');
}

if (import.meta.main) {
  const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const { values: a, positionals: [cmd] } = parseArgs({
    allowPositionals: true,
    options: { live: { type: 'string' }, manifest: { type: 'string' }, out: { type: 'string' }, version: { type: 'string' }, release: { type: 'string' } }
  });
  const live = json(a.live);
  const mode = releaseMode(live);
  if (cmd === 'mode') {
    console.log(mode.mode);
  } else if (cmd === 'plan') {
    const file = new URL('../package.json', import.meta.url);
    const text = readFileSync(file, 'utf8');
    const pkg = JSON.parse(text);
    const version = nextVersion(pkg.version, mode.mode === 'rn' ? live.web.latestVersion : live.apk.latestVersion);
    writeFileSync(file, text.replace(`"version": "${pkg.version}"`, `"version": "${version}"`));
    console.log(version);
  } else if (cmd === 'metadata') {
    const metadata = mode.mode === 'rn' ? rnMetadata(live, mode, a.version) : nextMetadata(live, json(a.manifest));
    writeFileSync(a.out, JSON.stringify(metadata, null, 2) + '\n');
  } else if (cmd === 'verify-release' && mode.mode === 'rn') {
    verifyImmutableRelease(mode.rn, json(a.release));
  } else throw new Error('Cần lệnh mode, plan, metadata hoặc verify-release.');
}
