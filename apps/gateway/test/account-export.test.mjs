import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, is, sql } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { schema } from '../dist/db/client.js';
import { EXPORTED, NOT_EXPORTED } from '../dist/services/account/export.js';
import { guest, makeApp, testDbProvider } from './helpers.mjs';

const s = schema;
const T = new Date('2026-12-20T03:00:00Z');

async function setup(env = {}) {
  const dbp = testDbProvider();
  const app = await makeApp({ AUTH_RATE_LIMIT_PER_MINUTE: '1000', ...env }, { db: dbp });
  return { app, db: await dbp.get(), close: async () => (await app.close(), await dbp.close()) };
}
const download = (app, headers) => app.inject({ url: '/v1/me/export', headers });

/** Dấu phải có chữ ngoài a–f: 'bbb' từng trùng ngẫu nhiên với một UUID trong tệp và làm CI đỏ oan */
/** Đổ dữ liệu có DẤU riêng (`mark`) của một người vào các bảng; `other` là người còn lại trong các quan hệ hai phía */
async function seed(db, me, mark, conversationId) {
  await db.update(s.users).set({ goal: `goal-${mark}` }).where(eq(s.users.id, me));
  await db.insert(s.socialProfiles).values({ userId: me, displayName: `ten-${mark}`, handle: `h.${mark}` });
  await db.insert(s.identities).values({ userId: me, provider: 'email', subject: `${mark}@vi.du`, display: `${mark[0]}***@vi.du` });
  await db.insert(s.passwordCredentials).values({ userId: me, passwordHash: `bam-mat-khau-${mark}` });
  await db.insert(s.attempts).values({ userId: me, skill: 'drill', correct: true, itemId: `bai-${mark}`, detailJson: { a: mark } });
  const [card] = await db.insert(s.srsCards).values({ userId: me, itemRef: `the-${mark}`, front: 'x', back: 'y', source: 'z', dueAt: T }).returning();
  await db.insert(s.srsReviews).values({ cardId: card.id, quality: mark === 'minh' ? 5 : 2 });
  await db.insert(s.xpEvents).values({ userId: me, clientEventId: crypto.randomUUID(), source: `xp-${mark}`, amount: 10, day: '2026-12-20' });
  await db.insert(s.consents).values({ userId: me, key: `dong-y-${mark}`, version: '1' });
  await db.insert(s.pushTokens).values({ userId: me, token: `token-day-${mark}-0123456789`, platform: 'android' });
  await db.insert(s.conversationMembers).values({ conversationId, userId: me });
  await db.insert(s.chatMessages).values({ conversationId, seq: mark === 'minh' ? 1 : 2, senderId: me, kind: 'text', body: `tin-${mark}` });
  const [fb] = await db
    .insert(s.feedbackReports)
    .values({ userId: me, kind: 'bug', body: `gop y dai cua ${mark}`, context: { appVersion: '1', build: '1', platform: 'web', osVersion: 'x', locale: 'vi', route: '/', recentRoutes: [] } })
    .returning();
  await db.insert(s.feedbackEvents).values({ feedbackId: fb.id, message: `tra-loi-${mark}` });
}

test('tải dữ liệu: đủ phần của mình, không một dấu vết nào của người kia hay của khóa bí mật', async () => {
  const { app, db, close } = await setup();
  try {
    const A = await guest(app);
    const B = await guest(app);
    const [a, b] = [A.body.userId, B.body.userId];
    const [conv] = await db.insert(s.conversations).values({ kind: 'dm', dmKey: [a, b].sort().join(':'), createdBy: b, lastSeq: 2 }).returning();
    await seed(db, a, 'minh', conv.id);
    await seed(db, b, 'xuan', conv.id);
    const [userA, userB] = [a, b].sort();
    const [f] = await db.insert(s.friendships).values({ userA, userB }).returning();
    await db.insert(s.friendChallenges).values({ friendshipId: f.id, invitedByA: true, status: 'accepted', version: 1, questions: [], scoreA: userA === a ? 5 : 1, scoreB: userA === a ? 1 : 5, expiresAt: T });
    await db.insert(s.friendRequests).values({ fromUserId: b, toUserId: a });
    await db.insert(s.userBlocks).values({ blockerId: b, blockedId: a });
    await db.insert(s.chatReports).values({ reporterId: b, reportedUserId: a, reason: 'spam', note: 'ghi-chu-xuan' });

    const res = await download(app, A.headers);
    assert.equal(res.statusCode, 200, res.body);
    assert.match(res.headers['content-disposition'], /^attachment; filename="becutit-du-lieu-\d{4}-\d\d-\d\d\.json"$/);
    assert.equal(res.headers['cache-control'], 'no-store');
    const file = res.json();
    assert.equal(file.account.id, a);
    assert.equal(file.account.goal, 'goal-minh');
    assert.deepEqual(Object.keys(file.data).sort(), Object.keys(EXPORTED).sort());
    const d = file.data;
    assert.equal(d.attempts[0].itemId, 'bai-minh');
    assert.deepEqual(d.attempts[0].detail, { a: 'minh' });
    assert.deepEqual(d.srs_reviews.map((r) => r.quality), [5]);
    assert.deepEqual(d.chat_messages.map((m) => m.body), ['tin-minh']);
    assert.equal(d.feedback_events[0].message, 'tra-loi-minh');
    assert.equal(d.identities[0].subject, 'minh@vi.du');
    assert.equal(d.friend_challenges[0].score, 5, 'điểm của mình, không phải của bạn');
    assert.equal(d.friend_requests[0].direction, 'received');
    assert.equal(d.friendships.length, 1);
    assert.equal(d.user_blocks.length, 0, 'không lộ việc bị người khác chặn');
    assert.equal(d.chat_reports.length, 0, 'không lộ việc bị báo cáo');

    // Rà cả tệp: không mã, tên, chữ nào của B; không bí mật nào của A
    assert.ok(!res.body.includes(b), 'lộ id người kia');
    assert.ok(!res.body.includes('xuan'), 'lộ dữ liệu người kia');
    for (const secret of ['bam-mat-khau', 'token-day-']) assert.ok(!res.body.includes(secret), `lộ ${secret}`);
    const [me] = await db.select().from(s.users).where(eq(s.users.id, a));
    assert.ok(!res.body.includes(me.recoveryCodeHash));
    for (const t of await db.select().from(s.refreshTokens).where(eq(s.refreshTokens.userId, a))) assert.ok(!res.body.includes(t.tokenHash));

    await app.audit.flush();
    const [log] = await db.select().from(s.auditEvents).where(sql`${s.auditEvents.type} = 'account.exported'`);
    assert.equal(log.userId, a);
  } finally {
    await close();
  }
});

test('mọi bảng gắn với người học phải được xuất hoặc có lý do không xuất', () => {
  const tables = Object.values(s).filter((v) => is(v, PgTable)).map(getTableConfig);
  const foreign = new Map(tables.map((t) => [t.name, t.foreignKeys.map((k) => getTableConfig(k.reference().foreignTable).name)]));
  const personal = [...foreign].filter(([name, to]) => name !== 'users' && to.includes('users')).map(([name]) => name);
  assert.ok(personal.length > 30, 'đọc được khóa ngoại');
  assert.deepEqual(personal.filter((t) => !EXPORTED[t] && !NOT_EXPORTED[t]), []);
  // không để tên bảng đã xóa/đổi nằm lại trong hai danh sách
  assert.deepEqual([...Object.keys(EXPORTED), ...Object.keys(NOT_EXPORTED)].filter((t) => !foreign.has(t)), []);
});

test('không có tài khoản thì 401; tài khoản chờ xóa vẫn tải được; quá 5 lần một giờ thì 429', async () => {
  const { app, close } = await setup();
  try {
    assert.equal((await download(app, {})).statusCode, 401);
    const A = await guest(app);
    const B = await guest(app);
    const del = await app.inject({ method: 'DELETE', url: '/v1/me', headers: A.headers, payload: { mode: 'grace' } });
    assert.equal(del.statusCode, 200);
    const first = await download(app, A.headers);
    assert.equal(first.statusCode, 200, first.body);
    assert.ok(first.json().account.deleteAt);
    for (let i = 0; i < 4; i++) assert.equal((await download(app, A.headers)).statusCode, 200);
    assert.equal((await download(app, A.headers)).statusCode, 429);
    assert.equal((await download(app, B.headers)).statusCode, 200, 'giới hạn theo từng người');
  } finally {
    await close();
  }
});
