import test from 'node:test';
import assert from 'node:assert/strict';
import { createDbHealth } from '../dist/services/health/dbHealth.js';
import { makeApp, testDbProvider } from './helpers.mjs';

/**
 * S0.3 — /healthz/db báo cơ sở dữ liệu hỏng cho dịch vụ canh sập, nhưng không được giữ Neon thức:
 * dịch vụ canh gọi mỗi vài phút, còn DB chỉ bị hỏi 3 giờ một lần khi đang khỏe.
 */

const MIN = 60_000;
function harness(ping) {
  let now = Date.parse('2026-12-23T00:00:00Z');
  let pings = 0;
  const health = createDbHealth(async () => {
    pings++;
    await ping?.();
  }, { clock: () => new Date(now), timeoutMs: 50 });
  return { health, advance: (ms) => (now += ms), pings: () => pings };
}

test('DB khỏe: gọi mỗi 5 phút trong 3 giờ chỉ chạm DB một lần', async () => {
  const h = harness();
  for (let i = 0; i < 36; i++) {
    assert.equal(await h.health.check(), true);
    h.advance(5 * MIN);
  }
  assert.equal(h.pings(), 1);
  assert.equal(await h.health.check(), true);
  assert.equal(h.pings(), 2, 'đủ 3 giờ thì hỏi lại');
});

test('DB hỏng: báo hỏng, một phút sau hỏi lại và tự báo khỏe khi DB sống lại', async () => {
  let broken = true;
  const h = harness(async () => {
    if (broken) throw new Error('quota exceeded');
  });
  assert.equal(await h.health.check(), false);
  broken = false;
  h.advance(30_000);
  assert.equal(await h.health.check(), false, 'chưa tới một phút thì dùng kết quả cũ');
  h.advance(31_000);
  assert.equal(await h.health.check(), true);
});

test('DB treo: quá thời gian chờ thì tính là hỏng', async () => {
  const h = harness(() => new Promise(() => {}));
  assert.equal(await h.health.check(), false);
});

test('có lỗi 5xx thì lần canh kế tiếp hỏi DB ngay, nhưng không quá một lần mỗi 10 giây', async () => {
  let broken = false;
  const h = harness(async () => {
    if (broken) throw new Error('down');
  });
  assert.equal(await h.health.check(), true);
  broken = true;
  h.advance(5_000);
  h.health.suspect();
  assert.equal(await h.health.check(), true, 'mới hỏi 5 giây trước');
  h.advance(6_000);
  assert.equal(await h.health.check(), false);
  assert.equal(h.pings(), 2);
});

test('nhiều lời gọi cùng lúc chỉ tạo một truy vấn', async () => {
  const h = harness(() => new Promise((r) => setTimeout(r, 10)));
  assert.deepEqual(await Promise.all([h.health.check(), h.health.check(), h.health.check()]), [true, true, true]);
  assert.equal(h.pings(), 1);
});

test('GET /healthz/db: 200 khi DB trả lời, không cần đăng nhập', async () => {
  const db = testDbProvider();
  const app = await makeApp({}, { db });
  try {
    const r = await app.inject({ url: '/healthz/db' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'healthy');
    assert.equal(r.headers['cache-control'], 'no-store');
  } finally {
    await app.close();
    await db.close();
  }
});

test('DB không mở được: /healthz/db trả 503 và không lộ chi tiết, /healthz vẫn 200', async () => {
  const db = { get: async () => { throw new Error('postgres://nguoi:matkhau@may/db hết hạn mức'); }, close: async () => {} };
  const app = await makeApp({}, { db });
  try {
    const r = await app.inject({ url: '/healthz/db' });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().status, 'db_unavailable');
    assert.doesNotMatch(r.body, /postgres|matkhau/);
    assert.equal((await app.inject({ url: '/healthz' })).statusCode, 200);
  } finally {
    await app.close();
  }
});

test('DB hỏng giữa chừng: request lỗi 500 làm lần canh kế tiếp thấy ngay', async () => {
  const real = testDbProvider();
  let broken = false;
  let now = Date.now();
  const db = { get: () => (broken ? Promise.reject(new Error('down')) : real.get()), close: async () => {} };
  const app = await makeApp({}, { db, clock: () => new Date(now) });
  try {
    assert.equal((await app.inject({ url: '/healthz/db' })).statusCode, 200);
    broken = true;
    now += 20_000;
    assert.equal((await app.inject({ url: '/healthz/db' })).statusCode, 200, 'chưa ai gặp lỗi thì dùng kết quả cũ');
    assert.equal((await app.inject({ method: 'POST', url: '/v1/auth/guest' })).statusCode, 500);
    assert.equal((await app.inject({ url: '/healthz/db' })).statusCode, 503);
  } finally {
    await app.close();
    await real.close();
  }
});
