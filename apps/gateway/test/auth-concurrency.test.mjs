import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { createDbProvider, schema } from '../dist/db/client.js';
import { classifyRefreshFailure, issueTokens, rotateRefreshToken, sha256 } from '../dist/services/auth/tokens.js';
import { logoutByRefreshToken, scheduleDeletion } from '../dist/services/auth/lifecycle.js';
import { revokeAllRefreshTokens } from '../dist/services/auth/accounts.js';
import { registerPushToken } from '../dist/services/push/tokens.js';

/**
 * Đua đồng thời giữa xoay vòng refresh token và các đường thu hồi/đăng ký push. CHỈ chạy trên Postgres thật
 * (TEST_DATABASE_URL): PGlite có một kết nối nên mọi giao dịch xếp hàng, không bao giờ lộ lỗi này (CI bỏ qua tệp này).
 * Cách dựng xen kẽ tất định: bọc `db.transaction` để giữ giao dịch thứ nhất ngay TRƯỚC commit, cho giao dịch thứ hai
 * chạy tới khi bị khóa chặn (hoặc xong luôn), rồi mới thả.
 */
const PG = process.env.TEST_DATABASE_URL;
const opts = { skip: !PG && 'cần TEST_DATABASE_URL (Postgres thật)', timeout: 30_000 };
const app = { jwt: { sign: () => 'access' } };
const dbp = PG ? createDbProvider({ DATABASE_URL: PG, PGLITE_DIR: 'memory://' }) : null;
test.after(() => dbp?.close());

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

test('đua: hai lần làm mới cùng một token => đúng một lần thắng', opts, async () => {
  const s = await session();
  const [a, b] = await interleave(s.db, rotate(s.token), rotate(s.token));
  assert.ok(a);
  assert.equal(b, null);
  assert.equal(await liveTokens(s.db, s.userId), 1);
});

const pushToken = () => ({ token: `fcm-${randomUUID()}`, platform: 'android', appBuild: 1, locale: 'vi' });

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
