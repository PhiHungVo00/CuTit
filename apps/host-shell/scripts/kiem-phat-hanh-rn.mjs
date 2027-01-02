/**
 * Kiểm tra sau phát hành React Native Android (read-only).
 * Đối chiếu `apps/landing/rn-release.json` với:
 *   1. https://becutit.me/apk/app-versions.json (và /apk/rn-release.json)
 *   2. https://becutit.me/tai-apk
 *   3. https://api-thu.becutit.me/v1/app/version?channel=rn&build=0 (và channel=apk) — chờ timer đồng bộ 5 phút + TTL Gateway 1 phút
 *   4. Tệp APK tại rn-release.json.url: đúng kích thước và SHA-256 (stream, không đệm cả tệp vào RAM)
 * Lệch bất kỳ mục nào đều thất bại rõ ràng (exit 1).
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pairedRn, validateReleasePair } from './release-plan.mjs';

export const DEFAULT_SITE_ORIGIN = 'https://becutit.me';
export const DEFAULT_GATEWAY_ORIGIN = 'https://api-thu.becutit.me';
const MAX_APK_BYTES = 2_147_483_647;
const LANDING_URL = 'https://becutit.me/tai-apk';

const deepEqualJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function checkAppVersionsManifest(live, rnReceipt) {
  const errors = [];
  if (!pairedRn(live)) {
    errors.push('app-versions.json chưa ở chế độ cặp RN (pairedRn không hợp lệ: cần apkFile=null và hai kênh trùng nhau).');
    return errors;
  }
  for (const ch of ['apk', 'rn']) {
    if (live[ch]?.latestVersion !== rnReceipt.version) {
      errors.push(`app-versions.json kênh ${ch}.latestVersion=${live[ch]?.latestVersion} ≠ ${rnReceipt.version}.`);
    }
    if (live[ch]?.latestBuild !== rnReceipt.build) {
      errors.push(`app-versions.json kênh ${ch}.latestBuild=${live[ch]?.latestBuild} ≠ ${rnReceipt.build}.`);
    }
  }
  return errors;
}

export function checkLandingReceipt(liveRn, rnReceipt) {
  const keys = [
    'kind', 'version', 'build', 'url', 'bytes', 'sha256',
    'minAndroid', 'applicationId', 'releaseProfile', 'sourceCommit',
    'targetSdk', 'signerSha256'
  ];
  const errors = [];
  if (!liveRn || typeof liveRn !== 'object') return ['rn-release.json công khai không phải JSON object.'];
  for (const k of keys) {
    if (liveRn[k] !== rnReceipt[k]) {
      errors.push(`rn-release.json công khai lệch trường ${k}: thực=${JSON.stringify(liveRn[k])}, mong=${JSON.stringify(rnReceipt[k])}.`);
    }
  }
  if (!deepEqualJson([...(Array.isArray(liveRn.abis) ? liveRn.abis : [])].sort(), [...rnReceipt.abis].sort())) {
    errors.push('rn-release.json công khai lệch trường abis.');
  }
  return errors;
}

export function checkDownloadPageHtml(html, rnReceipt, legacyReceipt = null) {
  const errors = [];
  if (typeof html !== 'string' || html.length === 0) return ['Trang /tai-apk rỗng.'];
  if (!html.includes(rnReceipt.url)) errors.push(`Trang /tai-apk thiếu URL tải RN: ${rnReceipt.url}.`);
  if (!html.includes(rnReceipt.version)) errors.push(`Trang /tai-apk thiếu phiên bản RN: ${rnReceipt.version}.`);
  if (!html.includes(rnReceipt.sha256)) errors.push(`Trang /tai-apk thiếu SHA-256 RN: ${rnReceipt.sha256}.`);
  if (legacyReceipt && !html.includes(legacyReceipt.url)) {
    errors.push(`Trang /tai-apk thiếu link APK Android 6: ${legacyReceipt.url}.`);
  }
  return errors;
}

export function checkGatewayVersionResponse(body, channel, rnReceipt) {
  const errors = [];
  if (!body || typeof body !== 'object') return [`Gateway /v1/app/version (${channel}) trả dữ liệu không hợp lệ.`];
  if (body.channel !== channel) errors.push(`Gateway (${channel}): channel=${body.channel} ≠ ${channel}.`);
  if (body.latestVersion !== rnReceipt.version) {
    errors.push(`Gateway (${channel}): latestVersion=${body.latestVersion} ≠ ${rnReceipt.version}.`);
  }
  if (body.latestBuild !== rnReceipt.build) {
    errors.push(`Gateway (${channel}): latestBuild=${body.latestBuild} ≠ ${rnReceipt.build}.`);
  }
  if (body.downloadUrl !== LANDING_URL) {
    errors.push(`Gateway (${channel}): downloadUrl=${body.downloadUrl} ≠ ${LANDING_URL}.`);
  }
  if (body.apkFile !== null) {
    errors.push(`Gateway (${channel}): apkFile phải là null ở chế độ cặp RN.`);
  }
  return errors;
}

function assertHttpsUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.username || u.password) {
    throw new Error(`Chỉ chấp nhận URL https không kèm thông tin đăng nhập: ${u.origin}${u.pathname}`);
  }
  return u;
}

/** Tải URL chỉ qua HTTPS, tối đa `maxRedirects` lần chuyển hướng. */
export async function fetchWithHttpsRedirects(url, { fetchImpl = fetch, maxRedirects = 5, timeoutMs = 30_000, headers = {} } = {}) {
  let current = assertHttpsUrl(url).toString();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetchImpl(current, {
      redirect: 'manual',
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.status >= 300 && res.status < 400) {
      if (hop === maxRedirects) throw new Error(`Quá ${maxRedirects} lần chuyển hướng khi tải ${url}.`);
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`Phản hồi chuyển hướng HTTP ${res.status} thiếu Location.`);
      await res.body?.cancel?.().catch(() => {});
      current = assertHttpsUrl(new URL(loc, current).toString()).toString();
      continue;
    }
    return res;
  }
  throw new Error(`Không tải được ${url}.`);
}

/** Tải APK dạng stream, kiểm đúng kích thước byte và mã băm SHA-256. */
export async function verifyRemoteApkStream(url, expected, { fetchImpl = fetch, timeoutMs = 300_000 } = {}) {
  const res = await fetchWithHttpsRedirects(url, { fetchImpl, timeoutMs, maxRedirects: 5 });
  if (!res.ok) {
    await res.body?.cancel?.().catch(() => {});
    throw new Error(`Tải APK thất bại: HTTP ${res.status}.`);
  }
  const lenHeader = res.headers.get('content-length');
  if (lenHeader !== null && /^\d+$/.test(lenHeader) && Number(lenHeader) !== expected.bytes) {
    await res.body?.cancel?.().catch(() => {});
    throw new Error(`Content-Length APK lệch: thực=${lenHeader}, mong=${expected.bytes}.`);
  }
  if (!res.body) throw new Error('Phản hồi tải APK không có thân dữ liệu.');

  const hash = createHash('sha256');
  const reader = res.body.getReader();
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > expected.bytes || total > MAX_APK_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error(`Kích thước APK vượt mức mong đợi (${total} > ${expected.bytes}).`);
      }
      hash.update(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  if (total !== expected.bytes) {
    throw new Error(`Kích thước APK tải về lệch: thực=${total}, mong=${expected.bytes}.`);
  }
  const sha256 = hash.digest('hex');
  if (sha256 !== expected.sha256) {
    throw new Error(`SHA-256 APK tải về lệch: thực=${sha256}, mong=${expected.sha256}.`);
  }
  return { bytes: total, sha256 };
}

export async function retryUntilOk(label, fn, { attempts = 1, delayMs = 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log } = {}) {
  let lastError;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn(i);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (i < attempts) {
        log(`CHỜ  ${label} (lần ${i}/${attempts}): ${msg} — thử lại sau ${Math.round(delayMs / 1000)}s`);
        if (delayMs > 0) await sleep(delayMs);
      }
    }
  }
  throw new Error(`${label} thất bại sau ${attempts} lần thử: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

const cacheBust = (url, attempt) => `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}-${attempt}`;

export async function runPostReleaseChecks({
  rnReceipt,
  legacyReceipt = null,
  siteOrigin = DEFAULT_SITE_ORIGIN,
  gatewayOrigin = DEFAULT_GATEWAY_ORIGIN,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  attempts = 6,
  delayMs = 15_000,
  // dong-bo-phien-ban.mjs chạy mỗi 5 phút + APP_VERSIONS_TTL_MS 1 phút => chờ tối đa ~7.5 phút
  gatewayAttempts = 16,
  gatewayDelayMs = 30_000,
  log = console.log
}) {
  const site = siteOrigin.replace(/\/$/, '');
  const gw = gatewayOrigin.replace(/\/$/, '');
  const results = [];
  const errors = [];

  async function runCheck(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
      log(`ĐẠT  ${name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name, ok: false, error: msg });
      errors.push(`${name}: ${msg}`);
      log(`HỎNG ${name} (${msg})`);
    }
  }

  await runCheck('app-versions.json công khai', () =>
    retryUntilOk('app-versions.json', async (attempt) => {
      const res = await fetchWithHttpsRedirects(cacheBust(`${site}/apk/app-versions.json`, attempt), {
        fetchImpl,
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const live = await res.json();
      const errs = checkAppVersionsManifest(live, rnReceipt);
      if (errs.length > 0) throw new Error(errs.join(' '));
    }, { attempts, delayMs, sleep, log })
  );

  await runCheck('rn-release.json công khai', () =>
    retryUntilOk('rn-release.json', async (attempt) => {
      const res = await fetchWithHttpsRedirects(cacheBust(`${site}/apk/rn-release.json`, attempt), {
        fetchImpl,
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const liveRn = await res.json();
      const errs = checkLandingReceipt(liveRn, rnReceipt);
      if (errs.length > 0) throw new Error(errs.join(' '));
    }, { attempts, delayMs, sleep, log })
  );

  await runCheck('trang tải /tai-apk', () =>
    retryUntilOk('/tai-apk', async (attempt) => {
      const res = await fetchWithHttpsRedirects(cacheBust(`${site}/tai-apk`, attempt), {
        fetchImpl,
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const errs = checkDownloadPageHtml(html, rnReceipt, legacyReceipt);
      if (errs.length > 0) throw new Error(errs.join(' '));
    }, { attempts, delayMs, sleep, log })
  );

  await runCheck('endpoint phiên bản Gateway (kênh rn và apk)', () =>
    retryUntilOk('Gateway /v1/app/version', async (attempt) => {
      const errs = [];
      for (const ch of ['rn', 'apk']) {
        const res = await fetchWithHttpsRedirects(cacheBust(`${gw}/v1/app/version?channel=${ch}&build=0`, attempt), {
          fetchImpl,
          headers: { 'Cache-Control': 'no-cache' },
          timeoutMs: 20_000
        });
        if (!res.ok) {
          errs.push(`kênh ${ch}: HTTP ${res.status}`);
          continue;
        }
        const body = await res.json();
        errs.push(...checkGatewayVersionResponse(body, ch, rnReceipt));
      }
      if (errs.length > 0) throw new Error(errs.join(' '));
    }, { attempts: gatewayAttempts, delayMs: gatewayDelayMs, sleep, log })
  );

  await runCheck('tải APK RN khớp kích thước và SHA-256', () =>
    retryUntilOk('APK RN download', async () => {
      await verifyRemoteApkStream(rnReceipt.url, rnReceipt, { fetchImpl });
    }, { attempts: 3, delayMs: 10_000, sleep, log })
  );

  const summary = [
    `### Kiểm sau phát hành RN Android \`${rnReceipt.version}\``,
    '',
    ...results.map((r) => `- ${r.ok ? 'ĐẠT' : 'HỎNG'} · ${r.name}${r.error ? ` — ${r.error}` : ''}`),
    '',
    `- URL APK: \`${rnReceipt.url}\``,
    `- SHA-256: \`${rnReceipt.sha256}\``,
    `- Kích thước: ${rnReceipt.bytes} byte`
  ].join('\n') + '\n';

  return { ok: errors.length === 0, results, errors, summary };
}

const defaultRn = new URL('../../landing/rn-release.json', import.meta.url);
const defaultLegacy = new URL('../../landing/legacy-apk-release.json', import.meta.url);

if (import.meta.main === undefined) throw new Error('Cần Node.js 24.2+ để chạy kiem-phat-hanh-rn.');
if (import.meta.main) {
  const { values: a } = parseArgs({
    options: {
      rn: { type: 'string' },
      legacy: { type: 'string' },
      'site-origin': { type: 'string', default: process.env.LANDING_SITE_ORIGIN || DEFAULT_SITE_ORIGIN },
      'gateway-origin': { type: 'string', default: process.env.GATEWAY_URL || DEFAULT_GATEWAY_ORIGIN }
    }
  });
  const rnPath = a.rn ?? defaultRn;
  const legacyPath = a.legacy ?? defaultLegacy;
  if (!existsSync(rnPath)) throw new Error('Không tìm thấy apps/landing/rn-release.json.');
  const rnReceipt = JSON.parse(readFileSync(rnPath, 'utf8'));
  const legacyReceipt = existsSync(legacyPath) ? JSON.parse(readFileSync(legacyPath, 'utf8')) : null;
  if (legacyReceipt) validateReleasePair(rnReceipt, legacyReceipt);

  const result = await runPostReleaseChecks({
    rnReceipt,
    legacyReceipt,
    siteOrigin: a['site-origin'],
    gatewayOrigin: a['gateway-origin']
  });

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.summary);
  }
  if (!result.ok) {
    console.error(`::error::Kiểm sau phát hành RN ${rnReceipt.version} thất bại: ${result.errors.join(' | ')}`);
    process.exitCode = 1;
  }
}
