import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { classifyRefreshFailure, retryRotation, issueTokens, rotateRefreshToken, sha256 } from '../dist/services/auth/tokens.js';
import { logoutByRefreshToken, scheduleDeletion } from '../dist/services/auth/lifecycle.js';
import { revokeAllRefreshTokens } from '../dist/services/auth/accounts.js';
import { registerPushToken } from '../dist/services/push/tokens.js';
import { makeApp, testDbProvider } from './helpers.mjs';

/**
 * Đua đồng thời giữa xoay vòng refresh token và các đường thu hồi/đăng ký push. CHỈ chạy trên Postgres thật
 * (TEST_DATABASE_URL): PGlite có một kết nối nên mọi giao dịch xếp hàng, không bao giờ lộ lỗi này (CI chạy tệp này ở job gateway-postgres).
 * Cách dựng xen kẽ tất định: bọc `db.transaction` để giữ giao dịch thứ nhất ngay TRƯỚC commit, cho giao dịch thứ hai
 * chạy tới khi bị khóa chặn (hoặc xong luôn), rồi mới thả.
 */
const PG = process.env.TEST_DATABASE_URL;
const opts = { skip: !PG && 'cần TEST_DATABASE_URL (Postgres thật)', timeout: 30_000 };
const app = { jwt: { sign: () => 'access' } };
const dbp = PG ? testDbProvider() : null;
/** Gateway thật trên CÙNG database (cho các ca đi qua route HTTP đổi/đặt lại mật khẩu); dựng lười, chỉ khi có Postgres */
let routeApp = null;
const sent = [];
const mail = { name: 'fake', available: () => true, send: async (to, _vi, _en, body) => void sent.push({ to, body }) };
async function gateway() {
  routeApp ??= makeApp({ AUTH_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '1000', AUTH_LOGIN_SLOWDOWN_MS: '0' }, { db: dbp, mail });
  return routeApp;
}
test.after(async () => {
  if (routeApp) await (await routeApp).close();
  await dbp?.close();
});

function heldBeforeCommit(db) {
  let reached, release;
  const atCommit = new Promise((r) => (reached = r));
  const gate = new Promise((r) => (release = r));
  const held = {
    transaction: (fn) =>
      db.transaction(async (tx) => {
        const out = await fn(tx);
        reached();
        await gate;
        return out;
      })
  };
  return { held, atCommit, release };
}

/** Chạy `first` tới sát commit, khởi động `second`, đợi nó bị khóa chặn (hoặc xong), thả `first`. */
async function interleave(db, first, second) {
  const g = heldBeforeCommit(db);
  const a = first(g.held);
  await Promise.race([g.atCommit, a]);
  let settled = false;
  const b = second(db).finally(() => (settled = true));
  b.catch(() => {});
  try {
    for (let i = 0; i < 400 && !settled; i++) {
      const [w] = await db.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
      if (w.n > 0) break;
      await new Promise((r) => setTimeout(r, 10));
    }
  } finally {
    g.release();
  }
  return Promise.all([a, b]);
}

async function session() {
  const db = await dbp.get();
  const [u] = await db.insert(schema.users).values({}).returning({ id: schema.users.id });
  const t = await issueTokens(app, db, u.id);
  const [row] = await db.select().from(schema.refreshTokens).where(eq(schema.refreshTokens.tokenHash, sha256(t.refreshToken)));
  return { db, userId: u.id, token: t.refreshToken, family: row.familyId };
}
const liveTokens = async (db, userId) =>
  (await db.select().from(schema.refreshTokens).where(and(eq(schema.refreshTokens.userId, userId), isNull(schema.refreshTokens.revokedAt)))).length;
const rotate = (token) => (db) => rotateRefreshToken(app, db, token);

for (const [name, revoke] of [
  ['đăng xuất một máy', (s) => (db) => logoutByRefreshToken(db, sha256(s.token), false, new Date())],
  ['đăng xuất mọi máy', (s) => (db) => logoutByRefreshToken(db, sha256(s.token), true, new Date())],
  ['đổi mật khẩu', (s) => (db) => db.transaction((tx) => revokeAllRefreshTokens(tx, s.userId, new Date()))],
  ['xóa tài khoản', (s) => (db) => scheduleDeletion(db, s.userId, new Date())]
]) {
  test(`đua: ${name} trong lúc đang xoay token => không còn token nào sống`, opts, async () => {
    const s = await session();
    const [rotated] = await interleave(s.db, rotate(s.token), revoke(s));
    assert.ok(rotated, 'xoay vòng đã thắng trước');
    assert.equal(await liveTokens(s.db, s.userId), 0, 'token vừa cấp phải bị thu hồi');
  });
}

test('đua: phát hiện dùng lại token cũ trong lúc họ đang xoay => cả họ bị thu hồi', opts, async () => {
  const s = await session();
  const second = await rotateRefreshToken(app, s.db, s.token);
  await interleave(s.db, rotate(second.refreshToken), (db) => classifyRefreshFailure(db, s.token));
  assert.equal(await liveTokens(s.db, s.userId), 0);
});

test('đua: gửi lại token trong lúc lần xoay đầu chưa commit => cấp lại, họ chỉ còn một token sống', opts, async () => {
  const s = await session();
  const [first, again] = await interleave(s.db, rotate(s.token), (db) => retryRotation(app, db, s.token));
  assert.ok(first);
  assert.ok(again && again.refreshToken !== first.refreshToken);
  assert.equal(await liveTokens(s.db, s.userId), 1);
});

test('đua: hai lần làm mới cùng một token => đúng một lần thắng', opts, async () => {
  const s = await session();
  const [a, b] = await interleave(s.db, rotate(s.token), rotate(s.token));
  assert.ok(a);
  assert.equal(b, null);
  assert.equal(await liveTokens(s.db, s.userId), 1);
});

const pushToken = () => ({ token: `fcm-${randomUUID()}`, platform: 'android', consentId: randomUUID(), optIn: true, appBuild: 1, locale: 'vi' });

test('đua: đăng ký push token trong lúc đang xoay token => phiên còn sống nên vẫn đăng ký được', opts, async () => {
  const s = await session();
  const [, ok] = await interleave(s.db, rotate(s.token), (db) => registerPushToken(db, s.userId, pushToken(), new Date(), s.family));
  assert.equal(ok, true);
});

test('đua: đăng xuất đã ghi nhưng chưa commit => đăng ký push token phải chờ rồi bị từ chối', opts, async () => {
  const s = await session();
  const [, ok] = await interleave(
    s.db,
    (db) => db.transaction((tx) => logoutByRefreshToken(tx, sha256(s.token), false, new Date())),
    (db) => registerPushToken(db, s.userId, pushToken(), new Date(), s.family)
  );
  assert.equal(ok, false);
});

test('đua: đăng ký push token giữ khóa => đăng xuất mọi máy đang xoay không bị deadlock', opts, async () => {
  const s = await session();
  const [ok] = await interleave(
    s.db,
    (db) => registerPushToken(db, s.userId, pushToken(), new Date(), s.family),
    (db) => logoutByRefreshToken(db, sha256(s.token), true, new Date())
  );
  assert.equal(ok, true);
  assert.equal(await liveTokens(s.db, s.userId), 0);
});

// ---------- Ba route đổi/đặt lại mật khẩu (đi qua HTTP thật, không gọi thẳng service) ----------
// Xoay vòng refresh token giữ giao dịch tới sát commit (đã cấp token MỚI nhưng chưa commit), route mật khẩu chạy chen vào:
// route phải chờ khóa dòng user rồi mới thu hồi, nên token vừa cấp cũng bị thu hồi. Nếu route không khóa đúng thứ tự,
// lệnh UPDATE thu hồi không thấy dòng token mới (chưa commit lúc đọc) => sót một phiên sống với mật khẩu cũ.

const PW = 'ca-phe-sua-da-42';
const NEW_PW = 'bun-bo-hue-cay-1';
const post = (a, url, payload, headers) => a.inject({ method: 'POST', url, payload, ...(headers ? { headers } : {}) });

/** Tài khoản mật khẩu qua /v1/auth/register => { a, db, username, userId, accessToken, refreshToken, backupCode } */
async function passwordAccount(label) {
  const a = await gateway();
  const username = `${label}.${randomUUID().slice(0, 8)}`;
  const r = await post(a, '/v1/auth/register', { username, password: PW });
  assert.equal(r.statusCode, 200, r.body);
  return { a, db: await dbp.get(), username, ...r.json() };
}
const refreshWorks = async (a, token) => (await post(a, '/v1/auth/refresh', { refreshToken: token })).statusCode === 200;

test('đua qua route: POST /v1/me/password trong lúc đang xoay token => chỉ còn phiên mới route trả về', opts, async () => {
  const s = await passwordAccount('doi.mk');
  const [rotated, res] = await interleave(s.db, rotate(s.refreshToken), () =>
    post(s.a, '/v1/me/password', { currentPassword: PW, newPassword: NEW_PW }, { authorization: `Bearer ${s.accessToken}` })
  );
  assert.ok(rotated, 'xoay vòng đã thắng trước');
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await liveTokens(s.db, s.userId), 1, 'chỉ còn đúng token route vừa cấp cho máy đang đổi mật khẩu');
  assert.equal(await refreshWorks(s.a, rotated.refreshToken), false, 'token cấp lúc chen ngang phải bị thu hồi');
  assert.equal(await refreshWorks(s.a, res.json().refreshToken), true, 'máy vừa đổi mật khẩu vẫn dùng được token mới');
});

test('đua qua route: POST /v1/auth/password/reset-backup trong lúc đang xoay token => không còn token nào sống', opts, async () => {
  const s = await passwordAccount('mk.du.phong');
  const [rotated, res] = await interleave(s.db, rotate(s.refreshToken), () =>
    post(s.a, '/v1/auth/password/reset-backup', { username: s.username, backupCode: s.backupCode, newPassword: NEW_PW })
  );
  assert.ok(rotated, 'xoay vòng đã thắng trước');
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await liveTokens(s.db, s.userId), 0);
  assert.equal(await refreshWorks(s.a, rotated.refreshToken), false);
});

test('đua qua route: POST /v1/auth/password/reset-email trong lúc đang xoay token => không còn token nào sống', opts, async () => {
  const s = await passwordAccount('quen.mk');
  const email = `quen.${randomUUID().slice(0, 8)}@example.com`;
  const auth = { authorization: `Bearer ${s.accessToken}` };
  assert.equal((await post(s.a, '/v1/me/email/start', { email, currentPassword: PW }, auth)).statusCode, 202);
  const verify = await post(s.a, '/v1/me/email/verify', { email, code: await codeFor(email) }, auth);
  assert.equal(verify.statusCode, 200, verify.body);
  assert.equal((await post(s.a, '/v1/auth/password/forgot', { usernameOrEmail: email })).statusCode, 202);
  const code = await codeFor(email);
  const [rotated, res] = await interleave(s.db, rotate(s.refreshToken), () =>
    post(s.a, '/v1/auth/password/reset-email', { usernameOrEmail: email, code, newPassword: NEW_PW })
  );
  assert.ok(rotated, 'xoay vòng đã thắng trước');
  assert.equal(res.statusCode, 204, res.body);
  assert.equal(await liveTokens(s.db, s.userId), 0);
  assert.equal(await refreshWorks(s.a, rotated.refreshToken), false);
});

/** Mã 6 số trong thư MỚI NHẤT gửi tới `to`; xóa thư sau khi đọc (quên mật khẩu gửi thư ở nền nên chờ tối đa 2 giây) */
async function codeFor(to) {
  for (let i = 0; i < 100; i++) {
    const idx = sent.findLastIndex((m) => m.to === to);
    if (idx >= 0) return sent.splice(idx, 1)[0].body.match(/\b(\d{6})\b/)[1];
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('không thấy thư gửi ' + to);
}
