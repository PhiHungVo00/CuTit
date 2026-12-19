import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { makeApp } from './helpers.mjs';

const LOOPBACK = '127.0.0.1';
const CLIENT_IP = '198.51.100.7';
const FORWARDED_CHAIN = `203.0.113.9, ${CLIENT_IP}`;

async function boot(t, env = {}) {
  const ips = [];
  const fixture = () => randomBytes(32).toString('hex');
  const app = await makeApp({
    NODE_ENV: 'production',
    HOST: LOOPBACK,
    PGLITE_DIR: 'memory://',
    JWT_SECRET: fixture(),
    AUDIT_IP_SALT: fixture(),
    AUTH_OTP_PEPPER: fixture(),
    ...env
  }, {
    logger: { level: 'info', stream: { write(line) {
      const { req } = JSON.parse(line);
      if (req) ips.push(req.remoteAddress);
    } } }
  });
  t.after(() => app.close());

  async function loggedIp(remoteAddress, forwardedFor) {
    const res = await app.inject({ url: '/healthz', remoteAddress, headers: { 'x-forwarded-for': forwardedFor } });
    assert.equal(res.statusCode, 200);
    return ips.pop();
  }

  return { app, loggedIp };
}

test('production loopback ghi IP client từ chuỗi chuyển tiếp', async (t) => {
  const { loggedIp } = await boot(t);
  for (const forwardedFor of [FORWARDED_CHAIN, CLIENT_IP, `${LOOPBACK}, ${CLIENT_IP}`]) {
    await t.test(forwardedFor, async () => {
      assert.equal(await loggedIp(LOOPBACK, forwardedFor), CLIENT_IP);
    });
  }
});

test('production loopback dùng IP socket của kết nối ngoài loopback', async (t) => {
  const { loggedIp } = await boot(t);
  assert.equal(await loggedIp('192.0.2.10', CLIENT_IP), '192.0.2.10');
});

test('giới hạn theo IP client sau proxy loopback giữ bộ đếm riêng', async (t) => {
  const { app } = await boot(t, { APP_VERSION_RATE_LIMIT_PER_MINUTE: '2' });
  const version = async (forwardedFor) => (await app.inject({
    url: '/v1/app/version?channel=web&build=1',
    remoteAddress: LOOPBACK,
    headers: { 'x-forwarded-for': forwardedFor }
  })).statusCode;

  assert.equal(await version(FORWARDED_CHAIN), 200);
  assert.equal(await version(`203.0.113.10, ${CLIENT_IP}`), 200);
  assert.equal(await version(`203.0.113.11, ${CLIENT_IP}`), 429);
  assert.equal(await version('198.51.100.8'), 200);
});

test('production HOST 0.0.0.0 giữ cách nhận IP qua proxy như trước', async (t) => {
  const { loggedIp } = await boot(t, { HOST: '0.0.0.0' });
  assert.equal(await loggedIp('192.0.2.10', CLIENT_IP), CLIENT_IP);
});

test('ngoài production chỉ ghi IP socket', async (t) => {
  const { loggedIp } = await boot(t, { NODE_ENV: 'test' });
  assert.equal(await loggedIp(LOOPBACK, CLIENT_IP), LOOPBACK);
});
