import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { RealtimeHub } from '../dist/services/realtime/RealtimeHub.js';
import { callApp, dm, person, rowsOf, startCall, act, call } from './call-helpers.mjs';

/**
 * Phiên bị thu hồi từ máy khác (đăng xuất mọi máy, đổi/đặt lại mật khẩu): Gateway rời mọi cuộc gọi, xóa push_tokens,
 * đóng WebSocket bằng 4401 (client làm mới token: máy bị thu hồi thành signed_out, máy còn phiên nối lại).
 * Đăng xuất MỘT máy không được đụng tới máy còn đăng nhập.
 */
const ENV = { AUTH_LOGIN_SLOWDOWN_MS: '0' };
const PASS = 'mat-khau-rat-dai-123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (t, url, payload, headers) => t.app.inject({ method: 'POST', url, payload, ...(headers ? { headers } : {}) });
const bearer = (s) => ({ authorization: `Bearer ${s.accessToken}` });

async function setup() {
  const t = await callApp(ENV, { revokeCloseDelayMs: 20 });
  const closed = [];
  const orig = t.app.realtime.closeUser.bind(t.app.realtime);
  t.app.realtime.closeUser = (userId, code, reason) => (closed.push({ userId, code }), orig(userId, code, reason));
  // tài khoản mật khẩu thật, đăng nhập trên HAI máy (hai họ refresh token)
  const username = `thu${randomUUID().slice(0, 8)}`;
  const r = await post(t, '/v1/auth/register', { username, password: PASS });
  assert.equal(r.statusCode, 200, r.body);
  const reg = r.json();
  const login = await post(t, '/v1/auth/login', { username, password: PASS });
  assert.equal(login.statusCode, 200, login.body);
  const db = await t.dbp.get();
  await db.insert(schema.socialProfiles).values({ userId: reg.userId, displayName: 'Chủ máy' });
  const me = { userId: reg.userId, headers: bearer(reg) };
  const friend = await person(t, 'bạn');
  const tokensOf = (u) => db.select().from(schema.pushTokens).where(eq(schema.pushTokens.userId, u.userId));
  for (const u of [me, friend]) {
    const p = await call(t, u, 'POST', '/v1/chat/push-tokens', { token: `tok-${randomUUID()}`, platform: 'android', appBuild: 1, locale: 'vi' });
    assert.equal(p.statusCode, 204, p.body);
  }
  const { callId } = (await startCall(t, me, await dm(t, me, friend))).json();
  assert.equal((await act(t, friend, callId, 'join')).statusCode, 200);
  return { t, db, closed, username, backupCode: reg.backupCode, a: reg, b: login.json(), me, friend, callId, tokensOf };
}

async function assertRevoked(s) {
  assert.ok((await rowsOf(s.t, s.callId)).c.endedAt, 'đã rời mọi cuộc gọi');
  assert.equal((await s.tokensOf(s.me)).length, 0, 'xóa push token của người bị thu hồi');
  assert.equal((await s.tokensOf(s.friend)).length, 1, 'không đụng người khác');
}
const mine = (s) => s.closed.filter((c) => c.userId === s.me.userId);

test('đăng xuất MỌI máy: rời cuộc gọi, xóa push token, đóng WebSocket 4401', async () => {
  const s = await setup();
  try {
    assert.equal((await post(s.t, '/v1/auth/logout', { refreshToken: s.b.refreshToken, everywhere: true })).statusCode, 204);
    await assertRevoked(s);
    assert.deepEqual(mine(s).map((c) => c.code), [4401]);
  } finally {
    await s.t.close();
  }
});

test('đăng xuất MỘT máy (máy khác còn đăng nhập), hoặc "mọi máy" bằng token đã chết: không đụng gì', async () => {
  const s = await setup();
  try {
    assert.equal((await post(s.t, '/v1/auth/logout', { refreshToken: s.b.refreshToken })).statusCode, 204);
    assert.equal((await post(s.t, '/v1/auth/logout', { refreshToken: s.b.refreshToken, everywhere: true })).statusCode, 204);
    assert.equal((await rowsOf(s.t, s.callId)).c.endedAt, null);
    assert.equal((await s.tokensOf(s.me)).length, 1);
    assert.equal(mine(s).length, 0);
  } finally {
    await s.t.close();
  }
});

test('đổi mật khẩu: rời cuộc gọi, xóa push token; đóng WebSocket SAU khi trả token mới', async () => {
  const s = await setup();
  try {
    const r = await post(s.t, '/v1/me/password', { currentPassword: PASS, newPassword: `${PASS}-moi` }, s.me.headers);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(mine(s).length, 0, 'chưa đóng khi máy này còn chưa nhận token mới');
    await assertRevoked(s);
    await sleep(80);
    assert.deepEqual(mine(s).map((c) => c.code), [4401]);
  } finally {
    await s.t.close();
  }
});

test('đặt lại mật khẩu bằng mã dự phòng: rời cuộc gọi, xóa push token, đóng ngay', async () => {
  const s = await setup();
  try {
    const r = await post(s.t, '/v1/auth/password/reset-backup', { username: s.username, backupCode: s.backupCode, newPassword: `${PASS}-moi` });
    assert.equal(r.statusCode, 200, r.body);
    await assertRevoked(s);
    assert.deepEqual(mine(s).map((c) => c.code), [4401]);
  } finally {
    await s.t.close();
  }
});

test('hẹn xóa tài khoản: xóa luôn push token', async () => {
  const s = await setup();
  try {
    const r = await s.t.app.inject({ method: 'DELETE', url: '/v1/me', headers: s.me.headers, payload: { mode: 'grace' } });
    assert.equal(r.statusCode, 200, r.body);
    await assertRevoked(s);
  } finally {
    await s.t.close();
  }
});

test('closeUser trong lúc hello còn chờ DB: kết nối đó đóng bằng ĐÚNG mã đã thu hồi', async () => {
  let release;
  const hub = new RealtimeHub({
    verify: () => new Promise((r) => (release = () => r({ ok: true, userId: 'u1', expMs: Date.now() + 60_000 }))),
    directory: { presenceAudience: async () => [], typingAudience: async () => [] },
    buildAllowed: () => true,
    sweepMs: 0
  });
  const handlers = {};
  let code;
  hub.attach({ readyState: 1, bufferedAmount: 0, send() {}, close: (c) => (code = c), terminate() {}, on: (e, fn) => (handlers[e] = fn) }, {});
  handlers.message(Buffer.from(JSON.stringify({ t: 'hello', v: 1, token: 'x'.repeat(30), build: 1, device: randomUUID() })), false);
  await sleep(5);
  hub.closeUser('u1', 4401);
  release();
  await sleep(5);
  assert.equal(code, 4401);
  hub.dispose();
});
