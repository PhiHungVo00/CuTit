import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { sha256 } from '../dist/services/auth/tokens.js';
import { RealtimeHub } from '../dist/services/realtime/RealtimeHub.js';
import { Client } from './ws-helpers.mjs';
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

async function setup(opts = {}) {
  const t = await callApp(ENV, { revokeCloseDelayMs: 20, ...opts });
  const closed = [];
  const orig = t.app.realtime.closeUser.bind(t.app.realtime);
  t.app.realtime.closeUser = (userId, code, ...rest) => (closed.push({ userId, code }), orig(userId, code, ...rest));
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
    const p = await call(t, u, 'POST', '/v1/chat/push-tokens', { token: `tok-${randomUUID()}`, platform: 'android', consentId: randomUUID(), optIn: true, appBuild: 1, locale: 'vi' });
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

const registerPush = (t, session) =>
  call(t, { headers: bearer(session) }, 'POST', '/v1/chat/push-tokens', { token: `tok-${randomUUID()}`, platform: 'android', consentId: randomUUID(), optIn: true, appBuild: 1, locale: 'vi' });

test('access token cũ của máy bị thu hồi không đăng ký lại được push token; token mới đăng ký được ngay', async () => {
  const s = await setup();
  try {
    const r = await post(s.t, '/v1/me/password', { currentPassword: PASS, newPassword: `${PASS}-moi` }, s.me.headers);
    assert.equal(r.statusCode, 200, r.body);
    const stale = await registerPush(s.t, s.b);
    assert.equal(stale.statusCode, 401, stale.body);
    assert.equal((await s.tokensOf(s.me)).length, 0);
    const fresh = await registerPush(s.t, r.json());
    assert.equal(fresh.statusCode, 204, fresh.body);
    assert.equal((await s.tokensOf(s.me)).length, 1);
  } finally {
    await s.t.close();
  }
});

test('đăng xuất một máy: access token của máy đó không đăng ký được push token, máy kia vẫn được', async () => {
  const s = await setup();
  try {
    assert.equal((await post(s.t, '/v1/auth/logout', { refreshToken: s.b.refreshToken })).statusCode, 204);
    assert.equal((await registerPush(s.t, s.b)).statusCode, 401);
    assert.equal((await registerPush(s.t, s.a)).statusCode, 204);
  } finally {
    await s.t.close();
  }
});

test('đổi mật khẩu: đóng trễ chỉ đóng kết nối của phiên cũ, giữ kết nối đã xác thực bằng token mới', async () => {
  const s = await setup({ revokeCloseDelayMs: 600 });
  const clients = [];
  try {
    await s.db.update(schema.users).set({ isGuest: false, isAdult: true, ageDeclaredAt: new Date() }).where(eq(schema.users.id, s.me.userId));
    await s.db.update(schema.socialProfiles).set({ handle: `h${randomUUID().replace(/-/g, '').slice(0, 12)}` }).where(eq(schema.socialProfiles.userId, s.me.userId));
    await s.t.app.listen({ port: 0, host: '127.0.0.1' });
    const connect = async (token) => {
      const c = new Client(`ws://127.0.0.1:${s.t.app.server.address().port}/ws`);
      clients.push(c);
      c.send({ t: 'hello', v: 1, token, build: 100, device: randomUUID() });
      await c.waitFrame((f) => f.t === 'hello_ok');
      return c;
    };
    const other = await connect(s.b.accessToken);
    const r = await post(s.t, '/v1/me/password', { currentPassword: PASS, newPassword: `${PASS}-moi` }, s.me.headers);
    assert.equal(r.statusCode, 200, r.body);
    const renewed = await connect(r.json().accessToken); // máy vừa đổi nối lại ngay
    const sneaky = new Client(`ws://127.0.0.1:${s.t.app.server.address().port}/ws`); // máy bị thu hồi nối lại bằng token cũ: chặn ngay ở hello
    clients.push(sneaky);
    sneaky.send({ t: 'hello', v: 1, token: s.b.accessToken, build: 100, device: randomUUID() });
    assert.equal((await other.waitClosed()).code, 4401);
    assert.equal((await sneaky.waitClosed()).code, 4401);
    await sleep(100);
    assert.equal(renewed.closed, null, 'kết nối mới của máy vừa đổi mật khẩu còn mở');
  } finally {
    for (const c of clients) c.terminate();
    await s.t.close();
  }
});

test('đặt lại mật khẩu bằng email: rời cuộc gọi, xóa push token, thu hồi phiên, đóng ngay', async () => {
  const codes = [];
  const mail = {
    name: 'fake',
    available: () => true,
    send: async (_to, _vi, _en, body) => {
      const m = body.match(/\b(\d{6})\b/);
      if (m) codes.push(m[1]);
    }
  };
  // quên mật khẩu gửi thư nền => chờ
  const codeFor = async () => {
    for (let i = 0; i < 100 && !codes.length; i++) await sleep(20);
    assert.ok(codes.length, 'không thấy thư có mã');
    return codes.shift();
  };
  const s = await setup({ mail });
  try {
    const email = `${s.username}@example.com`;
    assert.equal((await post(s.t, '/v1/me/email/start', { email, currentPassword: PASS }, s.me.headers)).statusCode, 202);
    const v = await post(s.t, '/v1/me/email/verify', { email, code: await codeFor() }, s.me.headers);
    assert.equal(v.statusCode, 200, v.body);
    assert.equal((await post(s.t, '/v1/auth/password/forgot', { usernameOrEmail: email })).statusCode, 202);
    const r = await post(s.t, '/v1/auth/password/reset-email', { usernameOrEmail: email, code: await codeFor(), newPassword: `${PASS}-moi` });
    assert.equal(r.statusCode, 204, r.body);
    await assertRevoked(s);
    assert.deepEqual(mine(s).map((c) => c.code), [4401]);
    for (const session of [s.a, s.b]) assert.equal((await post(s.t, '/v1/auth/refresh', { refreshToken: session.refreshToken })).statusCode, 401);
  } finally {
    await s.t.close();
  }
});

test('WebSocket: access token của phiên đã thu hồi không mở được (hello) cũng không gia hạn được (auth)', async () => {
  const s = await setup();
  const clients = [];
  try {
    await s.db.update(schema.users).set({ isGuest: false, isAdult: true, ageDeclaredAt: new Date() }).where(eq(schema.users.id, s.me.userId));
    await s.db.update(schema.socialProfiles).set({ handle: `h${randomUUID().replace(/-/g, '').slice(0, 12)}` }).where(eq(schema.socialProfiles.userId, s.me.userId));
    await s.t.app.listen({ port: 0, host: '127.0.0.1' });
    const connect = (token) => {
      const c = new Client(`ws://127.0.0.1:${s.t.app.server.address().port}/ws`);
      clients.push(c);
      c.send({ t: 'hello', v: 1, token, build: 100, device: randomUUID() });
      return c;
    };
    const kept = connect(s.a.accessToken);
    await kept.waitFrame((f) => f.t === 'hello_ok');
    assert.equal((await post(s.t, '/v1/auth/logout', { refreshToken: s.b.refreshToken })).statusCode, 204);
    assert.equal((await connect(s.b.accessToken).waitClosed()).code, 4401);
    kept.send({ t: 'auth', token: s.b.accessToken });
    assert.equal((await kept.waitClosed()).code, 4401);
    // phiên còn sống (kể cả sau khi xoay vòng refresh) vẫn mở được
    const rotated = await post(s.t, '/v1/auth/refresh', { refreshToken: s.a.refreshToken });
    assert.equal(rotated.statusCode, 200, rotated.body);
    for (const token of [s.a.accessToken, rotated.json().accessToken]) await connect(token).waitFrame((f) => f.t === 'hello_ok');
  } finally {
    for (const c of clients) c.terminate();
    await s.t.close();
  }
});

test('xoay vòng refresh: chèn token mới lỗi thì token cũ KHÔNG bị thu hồi (cùng một giao dịch)', async () => {
  const s = await setup();
  try {
    await s.db.execute(sql`create function chan_chen() returns trigger language plpgsql as $$ begin raise exception 'chen loi'; end $$`);
    await s.db.execute(sql`create trigger chan_chen before insert on refresh_tokens for each row execute function chan_chen()`);
    const failed = await post(s.t, '/v1/auth/refresh', { refreshToken: s.a.refreshToken });
    assert.equal(failed.statusCode, 500, failed.body);
    await s.db.execute(sql`drop trigger chan_chen on refresh_tokens`);
    const again = await post(s.t, '/v1/auth/refresh', { refreshToken: s.a.refreshToken });
    assert.equal(again.statusCode, 200, again.body);
  } finally {
    await s.t.close();
  }
});

test('xoay vòng đồng thời cùng một token: giống gửi lại vì mất phản hồi => chỉ một token mới còn sống, dùng token kia thì cả họ bị thu hồi', async () => {
  const s = await setup();
  try {
    const t = schema.refreshTokens;
    const liveTokens = () => s.db.select().from(t).where(and(eq(t.userId, s.me.userId), isNull(t.revokedAt)));
    const before = (await liveTokens()).length;
    const both = await Promise.all([1, 2].map(() => post(s.t, '/v1/auth/refresh', { refreshToken: s.a.refreshToken })));
    assert.deepEqual(both.map((r) => r.statusCode), [200, 200]);
    const live = await liveTokens();
    assert.equal(live.length, before, 'họ này vẫn chỉ có một token sống');
    const replaced = both.map((r) => r.json().refreshToken).filter((t) => !live.some((l) => l.tokenHash === sha256(t)));
    assert.equal(replaced.length, 1);
    assert.equal((await post(s.t, '/v1/auth/refresh', { refreshToken: replaced[0] })).statusCode, 401);
    assert.equal((await liveTokens()).length, before - 1, 'cả họ bị thu hồi, máy khác không đụng');
  } finally {
    await s.t.close();
  }
});

test('đăng xuất một máy: đóng WebSocket đang mở của máy đó (4401), không đụng máy khác', async () => {
  const s = await setup();
  const clients = [];
  try {
    await s.db.update(schema.users).set({ isGuest: false, isAdult: true, ageDeclaredAt: new Date() }).where(eq(schema.users.id, s.me.userId));
    await s.db.update(schema.socialProfiles).set({ handle: `h${randomUUID().replace(/-/g, '').slice(0, 12)}` }).where(eq(schema.socialProfiles.userId, s.me.userId));
    await s.t.app.listen({ port: 0, host: '127.0.0.1' });
    const connect = async (token) => {
      const c = new Client(`ws://127.0.0.1:${s.t.app.server.address().port}/ws`);
      clients.push(c);
      c.send({ t: 'hello', v: 1, token, build: 100, device: randomUUID() });
      await c.waitFrame((f) => f.t === 'hello_ok');
      return c;
    };
    const kept = await connect(s.a.accessToken);
    const gone = await connect(s.b.accessToken);
    assert.equal((await post(s.t, '/v1/auth/logout', { refreshToken: s.b.refreshToken })).statusCode, 204);
    assert.equal((await gone.waitClosed()).code, 4401);
    await sleep(100);
    assert.equal(kept.closed, null, 'máy khác còn nối');
    assert.equal(mine(s).length, 0, 'không đóng cả người dùng');
    assert.equal((await rowsOf(s.t, s.callId)).c.endedAt, null);
    assert.equal((await s.tokensOf(s.me)).length, 1);
  } finally {
    for (const c of clients) c.terminate();
    await s.t.close();
  }
});

test('closeFamily trong lúc hello/auth còn chờ DB: chỉ họ đó bị đóng', async () => {
  const pending = new Map();
  const hub = new RealtimeHub({
    verify: (token) => new Promise((r) => pending.set(token, () => r({ ok: true, userId: 'u1', family: token[0], expMs: Date.now() + 60_000 }))),
    directory: { presenceAudience: async () => [], typingAudience: async () => [] },
    buildAllowed: () => true,
    sweepMs: 0
  });
  const open = (token) => {
    const c = { handlers: {}, code: null };
    hub.attach({ readyState: 1, bufferedAmount: 0, send() {}, close: (x) => (c.code = x), terminate() {}, on: (e, fn) => (c.handlers[e] = fn) }, {});
    c.say = (frame) => c.handlers.message(Buffer.from(JSON.stringify(frame)), false);
    c.say({ t: 'hello', v: 1, token, build: 1, device: randomUUID() });
    return c;
  };
  const tk = (family) => family + 'x'.repeat(30);
  const renewing = open(tk('c')); // đã nối bằng họ c, sắp gia hạn bằng token họ a
  pending.get(tk('c'))();
  await sleep(5);
  renewing.say({ t: 'auth', token: tk('a') });
  const a = open(tk('a') + '1');
  const b = open(tk('b'));
  await sleep(5);
  hub.closeFamily('u1', 'a');
  for (const release of pending.values()) release();
  await sleep(5);
  assert.deepEqual([a.code, renewing.code, b.code], [4401, 4401, null]);
  hub.dispose();
});
