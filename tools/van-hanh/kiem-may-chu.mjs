// Bộ kiểm máy chủ thử sau khi cập nhật Gateway hoặc phát hành kho bài. Chỉ dùng HTTP công khai, không khóa nào.
// Tạo MỘT tài khoản khách, kiểm rồi xóa ngay. Không gọi AI (không tốn hạn mức).
// Log của repo công khai: chỉ in tên bước và mã HTTP, KHÔNG in token, mã khôi phục hay id.
// Dùng: node tools/van-hanh/kiem-may-chu.mjs  (GATEWAY_URL mặc định https://api-thu.becutit.me)
import { createHash } from 'node:crypto';

const BASE = (process.env.GATEWAY_URL ?? 'https://api-thu.becutit.me').replace(/\/$/, '');
const APP_ORIGIN = process.env.APP_ORIGIN ?? 'https://app.becutit.me';
const ADMIN_ORIGIN = process.env.ADMIN_ORIGIN ?? 'https://admin.becutit.me';

let failed = 0;
const report = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ĐẠT ' : 'HỎNG'} ${name}${detail ? ` (${detail})` : ''}`);
};

async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...headers,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000)
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, headers: res.headers, text, json };
}

async function step(name, fn) {
  try {
    await fn();
  } catch (err) {
    report(false, name, err instanceof Error ? err.message : 'lỗi');
  }
}

const expectStatus = (name, res, status) => report(res.status === status, name, `HTTP ${res.status}`);

await step('healthz', async () => expectStatus('healthz', await call('/healthz'), 200));
await step('healthz/db', async () => expectStatus('healthz/db', await call('/healthz/db'), 200));

await step('kho bài', async () => {
  const manifest = await call('/v1/content/manifest');
  expectStatus('kho bài: manifest', manifest, 200);
  if (!manifest.json) return;
  const hashes = [...new Set([manifest.json.shared.hash, ...Object.values(manifest.json.units).map((u) => u.hash)])];
  const bad = [];
  for (const hash of hashes) {
    const pack = await call(`/v1/content/packs/${hash}.json`);
    const actual = createHash('sha256').update(pack.text, 'utf8').digest('hex');
    if (pack.status !== 200 || actual !== hash) bad.push(`${hash.slice(0, 8)}: HTTP ${pack.status}`);
  }
  report(bad.length === 0, `kho bài: ${hashes.length} gói khớp mã băm, bản ${manifest.json.version}`, bad.join(', '));
});

await step('tài khoản khách', async () => {
  const guest = await call('/v1/auth/guest', { method: 'POST' });
  expectStatus('khách: tạo', guest, 200);
  if (guest.status !== 200) return;
  let { accessToken: token, refreshToken } = guest.json;
  try {
    const refreshed = await call('/v1/auth/refresh', { method: 'POST', body: { refreshToken } });
    expectStatus('khách: làm mới phiên', refreshed, 200);
    if (refreshed.status === 200) ({ accessToken: token, refreshToken } = refreshed.json);
    for (const path of ['/v1/preferences', '/v1/srs/due', '/v1/analytics/summary', '/v1/quota', '/v1/me/export']) {
      await step(path, async () => expectStatus(path, await call(path, { token }), 200));
    }
  } finally {
    // Luôn dọn tài khoản thử, kể cả khi một bước trên hỏng
    const erased = await call('/v1/me', { method: 'DELETE', token, body: { mode: 'now' } });
    expectStatus('khách: xóa tài khoản thử', erased, 200);
  }
});

await step('không token', async () => expectStatus('route người học không token bị chặn', await call('/v1/preferences'), 401));
await step('quản trị', async () => expectStatus('route quản trị không đăng nhập bị chặn', await call('/admin/v1/audit'), 401));

const corsOf = async (path, origin) =>
  (await call(path, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET' } })).headers.get('access-control-allow-origin');
await step('CORS', async () => {
  report((await corsOf('/v1/preferences', APP_ORIGIN)) === APP_ORIGIN, 'CORS: app được gọi');
  report((await corsOf('/admin/v1/audit', ADMIN_ORIGIN)) === ADMIN_ORIGIN, 'CORS: trang quản trị được gọi');
  report((await corsOf('/v1/preferences', 'https://la.invalid')) === null, 'CORS: nguồn lạ bị chặn');
});

console.log(failed ? `\n${failed} bước hỏng` : '\nTất cả đạt');
process.exitCode = failed ? 1 : 0;
