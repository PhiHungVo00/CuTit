import test from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, testDbProvider } from './helpers.mjs';

const path = '/v1/auth/recovery-options';

async function listen(t, env = {}, opts = {}) {
  const db = testDbProvider();
  let app;
  t.after(async () => { try { await app?.close(); } finally { await db.close(); } });
  app = await makeApp({ MAIL_PROVIDER: 'none', ...env }, { db, ...opts });
  // Kiểm HTTP thật qua loopback, không gọi Gateway đang chạy của người dùng.
  return app.listen({ host: '127.0.0.1', port: 0 });
}

test('không có nhà cung cấp: recovery-options công khai, chỉ false, không cache', async (t) => {
  const url = await listen(t);
  const res = await fetch(url + path);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { emailResetAvailable: false });
});

test('đã cấu hình: chỉ boolean chung, không gửi thư, không dùng tên/email/phiên', async (t) => {
  let sent = 0;
  const mail = {
    name: 'synthetic-no-send',
    available: () => true,
    send: async () => { sent++; throw new Error('must not send mail for capability'); }
  };
  const url = await listen(t, {}, { mail });
  for (const suffix of ['', '?username=nonexistent-synthetic']) {
    const res = await fetch(url + path + suffix);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { emailResetAvailable: true });
  }
  assert.equal(sent, 0);
});

test('recovery-options giữ trần IP chung của /v1/auth', async (t) => {
  const url = await listen(t, { AUTH_RATE_LIMIT_PER_MINUTE: '10' });
  for (let i = 0; i < 10; i++) {
    const res = await fetch(url + path);
    assert.equal(res.status, 200);
    await res.json();
  }
  const last = await fetch(url + path);
  assert.equal(last.status, 429);
  await last.json();
});
