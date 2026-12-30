import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq, isNull } from 'drizzle-orm';
import { createDbProvider, schema } from '../dist/db/client.js';
import { REFRESH_RETRY_MS, classifyRefreshFailure, issueTokens, retryRotation, rotateRefreshToken } from '../dist/services/auth/tokens.js';
import { logoutByRefreshToken, scheduleDeletion } from '../dist/services/auth/lifecycle.js';
import { sha256 } from '../dist/services/auth/tokens.js';
import { makeApp, guest } from './helpers.mjs';

/** Máy gửi lại token vừa xoay vòng vì chưa nhận được phản hồi (tải lại trang, rớt mạng) */
const signer = { jwt: { sign: () => 'access' } };
const T0 = new Date('2026-12-20T03:00:00.000Z');
const at = (ms) => new Date(T0.getTime() + ms);

let dbp, db, app;
test.before(async () => {
  dbp = createDbProvider({ PGLITE_DIR: 'memory://' });
  db = await dbp.get();
  app = await makeApp({ AUTH_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '1000' }, { db: dbp });
});
test.after(async () => {
  await app.close();
  await dbp.close();
});

async function rotatedOnce() {
  const [u] = await db.insert(schema.users).values({}).returning({ id: schema.users.id });
  const t1 = (await issueTokens(signer, db, u.id, T0)).refreshToken;
  const t2 = (await rotateRefreshToken(signer, db, t1, T0)).refreshToken;
  return { userId: u.id, t1, t2 };
}
const live = async (userId) =>
  (await db.select().from(schema.refreshTokens).where(and(eq(schema.refreshTokens.userId, userId), isNull(schema.refreshTokens.revokedAt)))).length;
const refresh = (refreshToken) => app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken } });

test('Mất phản hồi: gửi lại ngay => 200, phiên mới dùng tiếp được, mất phản hồi lần nữa vẫn cứu được', async () => {
  const { body } = await guest(app);
  assert.equal((await refresh(body.refreshToken)).statusCode, 200); // phản hồi này coi như mất
  assert.equal((await refresh(body.refreshToken)).statusCode, 200); // và lần này
  const again = await refresh(body.refreshToken);
  assert.equal(again.statusCode, 200, again.body);
  assert.equal(again.json().userId, body.userId);
  assert.equal(await live(body.userId), 1, 'họ chỉ có một token sống');
  assert.equal((await refresh(again.json().refreshToken)).statusCode, 200);
});

test('Hai nơi cùng giữ token: nơi gửi lại được cấp, nơi kia làm mới => lộ ra và cả họ bị thu hồi', async () => {
  const { body } = await guest(app);
  const owner = (await refresh(body.refreshToken)).json().refreshToken;
  const thief = (await refresh(body.refreshToken)).json().refreshToken;
  assert.equal((await refresh(owner)).statusCode, 401);
  assert.equal((await refresh(thief)).statusCode, 401);
  assert.equal(await live(body.userId), 0);
});

test('Mất phản hồi, 5 phút 34 giây sau mới gửi lại => vẫn được cấp, họ chỉ còn một token sống', async () => {
  const s = await rotatedOnce();
  const next = await retryRotation(signer, db, s.t1, at(334_000));
  assert.ok(next);
  assert.notEqual(next.refreshToken, s.t2);
  assert.equal(await live(s.userId), 1);
});

test('Quá 24 giờ => không cấp lại', async () => {
  const s = await rotatedOnce();
  assert.equal(await retryRotation(signer, db, s.t1, at(REFRESH_RETRY_MS)), null);
  assert.ok(await retryRotation(signer, db, s.t1, at(REFRESH_RETRY_MS - 1)));
});

test('Hai nơi cùng giữ token ở gần cuối cửa sổ: nơi gửi lại được cấp, nơi kia bị lộ và cả họ bị thu hồi', async () => {
  const s = await rotatedOnce();
  assert.ok(await retryRotation(signer, db, s.t1, at(REFRESH_RETRY_MS - 1)));
  const now = at(REFRESH_RETRY_MS);
  assert.equal(await rotateRefreshToken(signer, db, s.t2, now), null);
  assert.equal(await retryRotation(signer, db, s.t2, now), null);
  const failure = await classifyRefreshFailure(db, s.t2, now);
  assert.equal(failure.kind, 'reused');
  assert.equal(await live(s.userId), 0);
});

test('Token kế tiếp đã được dùng (kể cả cùng mili giây) => không cấp lại', async () => {
  const s = await rotatedOnce();
  assert.ok(await rotateRefreshToken(signer, db, s.t2, T0));
  assert.equal(await retryRotation(signer, db, s.t1, at(1)), null);
});

test('Đã đăng xuất hoặc đang chờ xóa tài khoản => không cấp lại', async () => {
  const out = await rotatedOnce();
  await logoutByRefreshToken(db, sha256(out.t2), false, at(10));
  assert.equal(await retryRotation(signer, db, out.t1, at(20)), null);
  assert.equal(await retryRotation(signer, db, out.t2, at(20)), null, 'token bị thu hồi do đăng xuất');
  const del = await rotatedOnce();
  await scheduleDeletion(db, del.userId, at(10));
  assert.equal(await retryRotation(signer, db, del.t1, at(20)), null);
  assert.equal(await live(del.userId), 0);
});
