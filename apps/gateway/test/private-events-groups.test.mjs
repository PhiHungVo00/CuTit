import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { testDbProvider } from './helpers.mjs';
import { bearer, enrollFully, grant, makeAdminApp } from './admin-helpers.mjs';
import { member } from './social-helpers.mjs';

const env = { PRIVATE_EVENT_SHARING_ENABLED: 'true', CHAT_ENABLED: 'true', PRIVATE_EVENTS_ENABLED: 'true' };
const words = (name) => Array.from({ length: 7 }, (_, i) => ({ vi: name + i, en: 'word' + i, reviewed: true }));
const release = (version) => ({ version, snapshot: { words: words('v' + version) }, manifest: {} });
const admin = '/admin/v1/private-events', learner = '/v1/private-events';
const ok = (r) => { assert.equal(r.statusCode, 200, r.body); return r.json(); };
const post = (who, url, payload, app = ctx.app) => app.inject({ method: 'POST', url, payload, headers: who.headers });
const get = (who, url = learner, app = ctx.app) => app.inject({ method: 'GET', url, headers: who.headers });
let ctx, db, editor, reviewer, clockMark;
const createdEvents = [], createdGroups = [], createdUsers = [];

const draft = (now) => ({ title: 'Từ vựng', version: 1,
  startsAt: new Date(now + 60_000).toISOString(), endsAt: new Date(now + 120_000).toISOString() });
const play = (who, id, body) => post(who, learner + '/' + id, body);
const join = { action: 'join', consent: true };
const move = (who, id, action) => post(who, admin + '/' + id, { action });
const boardUrl = (id, version) => learner + '/' + id + '/board-v' + version;

before(async () => {
  ctx = await makeAdminApp(env, { dbp: testDbProvider() });
  db = await ctx.db();
  // Nhân sự quản trị riêng, không phải người học
  const staff = async (name, role) => {
    const { userId } = await grant(ctx, name, role);
    const auth = await enrollFully(ctx, name);
    return { userId, headers: bearer(auth.accessToken) };
  };
  editor = await staff('ed.demo', 'editor');
  reviewer = await staff('rev.demo', 'reviewer');
  // Mốc giờ sau khi dựng nhân sự; cleanup() đặt lại để hội thoại quản trị không hết hạn giữa các ca.
  clockMark = ctx.state.now;
  await db.insert(schema.contentReleases).values(release(1));
});

after(async () => {
  await cleanup();
  await ctx?.close();
});

// Mỗi ca tự dọn dữ liệu đã tạo
async function cleanup() {
  if (clockMark !== undefined) ctx.state.now = clockMark;
  if (createdEvents.length) await db.delete(schema.privateEvents)
    .where(inArray(schema.privateEvents.id, createdEvents.splice(0)));
  if (createdGroups.length) await db.delete(schema.conversations)
    .where(inArray(schema.conversations.id, createdGroups.splice(0)));
  if (createdUsers.length) await db.delete(schema.users)
    .where(inArray(schema.users.id, createdUsers.splice(0)));
}

// Tạo người học qua API nhưng theo dõi để dọn
async function user(name) {
  const p = await member({ ...ctx, clock: { now: ctx.clock() },
    call: (who, method, url, payload) => ctx.app.inject({ headers: who.headers, method, url, payload }) }, name);
  createdUsers.push(p.userId);
  return p;
}

// Chèn thẳng nhiều người học hợp lệ (users + socialProfiles) cho ca đông
function letters(n) {
  let s = '';
  do { s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } while (n > 0);
  return s;
}
async function fastUsers(n, prefix = 'Ban') {
  const rows = Array.from({ length: n }, (_, i) => {
    const id = randomUUID();
    createdUsers.push(id);
    return { userId: id, id, handle: 'u' + randomUUID().replace(/-/g, '').slice(0, 20),
      name: (prefix.replace(/[^A-Za-z]/g, '') + letters(i)).slice(0, 24) };
  });
  await db.insert(schema.users).values(rows.map(r => ({ id: r.id, isGuest: false })));
  await db.insert(schema.socialProfiles).values(rows.map(r => ({
    userId: r.id, displayName: r.name, handle: r.handle
  })));
  return rows;
}

// Tạo nhóm/hội thoại trực tiếp; joinedAt có thể là Date hoặc hàm theo người
async function makeGroup(people, { kind = 'group', joinedAt = new Date(ctx.state.now - 1000) } = {}) {
  const id = randomUUID();
  createdGroups.push(id);
  const ids = people.map(p => p.userId);
  const base = { id, kind, lastSeq: 1 };
  await db.insert(schema.conversations).values(kind === 'group'
    ? { ...base, title: 'Nhóm ' + id.slice(0, 6) }
    : { ...base, title: null, dmKey: [...ids].sort().join(':') });
  await db.insert(schema.conversationMembers).values(people.map((p, i) => ({
    conversationId: id, userId: p.userId, role: i === 0 ? 'owner' : 'member',
    joinedAt: typeof joinedAt === 'function' ? joinedAt(p, i) : joinedAt
  })));
  return id;
}

async function publishEvent() {
  const { id } = ok(await post(editor, admin, draft(ctx.state.now)));
  createdEvents.push(id);
  ok(await move(editor, id, 'submit'));
  ok(await move(reviewer, id, 'approve'));
  ok(await move(reviewer, id, 'publish'));
  return id;
}

// Chèn điểm trực tiếp: danh sách [người, điểm]
async function entries(id, list) {
  await db.insert(schema.privateEventEntries).values(list.map(([p, score]) => ({
    eventId: id, userId: p.userId, score
  })));
}

// Ba bảng: V1 lấy từ danh sách sự kiện; V2/V3 trả nguyên phản hồi
async function boards(who, id) {
  const list = ok(await get(who));
  const event = list.events.find(e => e.id === id);
  return {
    v1: event?.standings ?? [], state: event?.state,
    v2: await get(who, boardUrl(id, 2)), v3: await get(who, boardUrl(id, 3))
  };
}
const boardRows = (res) => res.statusCode === 200 ? ok(res).standings : res.statusCode;
const scoresOf = (rows) => Array.isArray(rows) ? rows.map(r => r.score).sort((a, b) => a - b) : rows;
const rankRows = (rows) => rows.map(({ score, rank }) => ({ score, rank })).sort((a, b) => a.score - b.score);

async function expectSeen(who, id, expected) {
  const b = await boards(who, id);
  assert.deepEqual(scoresOf(b.v1), expected);
  assert.deepEqual(scoresOf(boardRows(b.v2)), expected);
  assert.deepEqual(scoresOf(boardRows(b.v3)), expected);
}
async function expectGone(who, id) {
  const b = await boards(who, id);
  assert.deepEqual(b.v1, []);
  assert.equal(b.v2.statusCode, 404);
  assert.equal(b.v3.statusCode, 404);
}

test('1. nhóm nối tiếp A-B, B-C: mỗi người chỉ thấy nhóm mình, đủ V1/V2/V3, hạng cục bộ, không lộ bí danh', async () => {
  try {
    const a = await user('Alice'), b = await user('Binh'), c = await user('Cam');
    await makeGroup([a, b]);
    await makeGroup([b, c]);
    const id = await publishEvent();
    await entries(id, [[a, 1], [b, 4], [c, 5]]);
    ctx.advance(120_000);
    // Hạng tính trong danh sách thấy được: A hạng 2, không phải hạng 3 toàn cục
    const expected = new Map([
      [a, { scores: [1, 4], rows: [{ score: 1, rank: 2 }, { score: 4, rank: 1 }] }],
      [b, { scores: [1, 4, 5], rows: [{ score: 1, rank: 3 }, { score: 4, rank: 2 }, { score: 5, rank: 1 }] }],
      [c, { scores: [4, 5], rows: [{ score: 4, rank: 2 }, { score: 5, rank: 1 }] }]
    ]);
    for (const [who, exp] of expected) {
      await expectSeen(who, id, exp.scores);
      const bd = await boards(who, id);
      for (const rows of [bd.v1, boardRows(bd.v2), boardRows(bd.v3)]) {
        assert.deepEqual(rankRows(rows), exp.rows);
        assert.equal(rows.filter(r => r.mine).length, 1);
      }
    }
    // Không lộ alias của người không chung nhóm ở JSON A và C
    const rowsDb = await db.select({ userId: schema.privateEventEntries.userId,
      alias: schema.privateEventEntries.anonymousId }).from(schema.privateEventEntries)
      .where(eq(schema.privateEventEntries.eventId, id));
    const alias = Object.fromEntries(rowsDb.map(r => [r.userId, r.alias.slice(0, 8)]));
    const bodies = async (who) => [
      (await get(who)).body,
      (await get(who, boardUrl(id, 2))).body,
      (await get(who, boardUrl(id, 3))).body
    ];
    for (const body of await bodies(a)) assert.ok(!body.includes(alias[c.userId]));
    for (const body of await bodies(c)) assert.ok(!body.includes(alias[a.userId]));
  } finally { await cleanup(); }
});

test('2. A và B chung hai nhóm: mỗi người đúng một dòng, bảng có 2 dòng', async () => {
  try {
    const a = await user('Alice'), b = await user('Binh');
    await makeGroup([a, b]);
    await makeGroup([a, b]);
    const id = await publishEvent();
    await entries(id, [[a, 5], [b, 3]]);
    ctx.advance(120_000);
    for (const who of [a, b]) {
      await expectSeen(who, id, [3, 5]);
      const bd = await boards(who, id);
      for (const rows of [bd.v1, boardRows(bd.v2), boardRows(bd.v3)]) {
        assert.equal(rows.length, 2);
        assert.equal(rows.filter(r => r.mine).length, 1);
      }
    }
  } finally { await cleanup(); }
});

test('3a. không nhóm, nhóm 1 người, nhóm 21 người, hội thoại 1-1: danh sách rỗng, join 404', async () => {
  try {
    const p1 = await user('Khong'), p2 = await user('Mot'), p3 = await user('HaiMuoiMot'), p4 = await user('RiEng');
    const extra = await fastUsers(20, 'ThanhVien');
    const p5 = extra[0];
    await makeGroup([p2]);
    await makeGroup([p3, ...extra]);
    await makeGroup([p4, p5], { kind: 'dm' });
    const id = await publishEvent();
    ctx.advance(60_000);
    for (const p of [p1, p2, p3, p4]) {
      assert.deepEqual(ok(await get(p)).events, []);
      assert.equal((await play(p, id, join)).statusCode, 404);
    }
  } finally { await cleanup(); }
});

test('3b. đã nộp rồi nhóm vượt 20 người: V1 rỗng, V2/V3 404', async () => {
  try {
    const viewer = await user('NguoiXem'), other = await user('DongDoi');
    const t0 = ctx.state.now;
    const g = await makeGroup([viewer, other]);
    const id = await publishEvent();
    ctx.advance(60_000);
    await entries(id, [[viewer, 5]]);
    const extra = await fastUsers(19, 'PhuThem');
    ctx.advance(60_000);
    // Nhóm 2 người còn hợp lệ
    assert.equal(boardRows((await boards(viewer, id)).v2).length, 1);
    // Thêm 19 người, cùng vào trước khi phát hành → nhóm có 21 người
    await db.insert(schema.conversationMembers).values(extra.map(p => ({
      conversationId: g, userId: p.userId, role: 'member', joinedAt: new Date(t0 - 1000)
    })));
    await expectGone(viewer, id);
  } finally { await cleanup(); }
});

test('4. B vào X sau phát hành nhưng hợp lệ nhờ Y: A và B không thấy nhau ở V1/V2/V3', async () => {
  try {
    const a = await user('Alice'), b = await user('Binh'), c = await user('Cam'), d = await user('Dao');
    const t0 = ctx.state.now;
    const id = await publishEvent();
    // X: A, D vào trước; B vào sau. Y: B, C vào trước.
    await makeGroup([a, b, d], { joinedAt: p => new Date(p === b ? t0 + 1000 : t0 - 1000) });
    await makeGroup([b, c], { joinedAt: new Date(t0 - 1000) });
    ctx.advance(60_000);
    // Cả A và B đều chơi được
    ok(await play(a, id, join));
    ok(await play(b, id, join));
    await db.update(schema.privateEventEntries).set({ score: 5 })
      .where(and(eq(schema.privateEventEntries.eventId, id), eq(schema.privateEventEntries.userId, a.userId)));
    await db.update(schema.privateEventEntries).set({ score: 4 })
      .where(and(eq(schema.privateEventEntries.eventId, id), eq(schema.privateEventEntries.userId, b.userId)));
    await entries(id, [[c, 3], [d, 2]]);
    ctx.advance(60_000);
    await expectSeen(a, id, [2, 5]);
    await expectSeen(b, id, [3, 4]);
    await expectSeen(c, id, [3, 4]);
    await expectSeen(d, id, [2, 5]);
  } finally { await cleanup(); }
});

test('5. rời nhóm và giải tán nhóm: mất quyền xem ngay, thu quyền chia sẻ tên', async () => {
  try {
    const a = await user('Alice'), b = await user('Binh'), c = await user('Cam'), d = await user('Dao');
    const g1 = await makeGroup([a, b]);
    const g2 = await makeGroup([b, c]);
    await makeGroup([a, d]);
    const id = await publishEvent();
    await entries(id, [[a, 5], [b, 4], [c, 3], [d, 2]]);
    const grantHex = 'a'.repeat(64);
    await db.insert(schema.privateEventSharing).values([
      { eventId: id, userId: b.userId, chibi: 'hat', grant: grantHex },
      { eventId: id, userId: c.userId, chibi: 'pony', grant: grantHex }
    ]);
    ctx.advance(120_000);
    await expectSeen(a, id, [2, 4, 5]);
    await expectSeen(b, id, [3, 4, 5]);
    // B rời nhóm chung với A
    await db.update(schema.conversationMembers).set({ leftAt: ctx.clock() })
      .where(and(eq(schema.conversationMembers.conversationId, g1), eq(schema.conversationMembers.userId, b.userId)));
    const shareB = async () => (await db.select().from(schema.privateEventSharing)
      .where(and(eq(schema.privateEventSharing.eventId, id), eq(schema.privateEventSharing.userId, b.userId))))[0];
    assert.equal((await shareB()).chibi, null);
    assert.equal((await shareB()).grant, null);
    await expectSeen(a, id, [2, 5]);
    await expectSeen(b, id, [3, 4]);
    // Giải tán nhóm B-C
    const { dissolveConversation } = await import('../dist/services/chat/groups/quan-ly.js');
    await db.transaction(tx => dissolveConversation(tx, g2, ctx.clock()));
    const shareC = async () => (await db.select().from(schema.privateEventSharing)
      .where(and(eq(schema.privateEventSharing.eventId, id), eq(schema.privateEventSharing.userId, c.userId))))[0];
    assert.equal((await shareC()).chibi, null);
    assert.equal((await shareC()).grant, null);
    await expectGone(b, id);
    await expectGone(c, id);
    await expectSeen(a, id, [2, 5]);
  } finally { await cleanup(); }
});

test('6. hơn 100 người: cắt 100 dòng, luôn có dòng mình, hạng tính trên toàn bộ 115 người', async () => {
  try {
    const viewer = await user('NguoiXem');
    const others = await fastUsers(114, 'BanKhac');
    const t0 = ctx.state.now;
    for (let i = 0; i < 6; i++) {
      await makeGroup([viewer, ...others.slice(i * 19, (i + 1) * 19)],
        { joinedAt: new Date(t0 - 1000) });
    }
    const id = await publishEvent();
    // Người xem điểm thấp nhất (0), 114 người điểm 1..5
    await entries(id, [[viewer, 0], ...others.map((p, i) => [p, 1 + (i % 5)])]);
    ctx.advance(120_000);
    const check = async (expectedRank, topMine) => {
      const bd = await boards(viewer, id);
      for (const rows of [bd.v1, boardRows(bd.v2), boardRows(bd.v3)]) {
        assert.equal(rows.length, 100);
        assert.equal(rows.filter(r => r.mine).length, 1);
        assert.equal(rows.find(r => r.mine).rank, expectedRank);
        assert.equal(rows[0].rank, 1);
        if (topMine) assert.equal(rows[0].mine, true);
      }
    };
    await check(115, false);
    // Thay điểm: người xem cao nhất (5), người khác 0..4
    await db.delete(schema.privateEventEntries).where(eq(schema.privateEventEntries.eventId, id));
    await entries(id, [[viewer, 5], ...others.map((p, i) => [p, i % 5])]);
    await check(1, true);
  } finally { await cleanup(); }
});

test('7. sự kiện cũ có groupId: nhóm khác không thấy, không chơi được', async () => {
  try {
    const a = await user('Alice'), b = await user('Binh'), c = await user('Cam'), d = await user('Dao');
    const g1 = await makeGroup([a, b]);
    await makeGroup([c, d]);
    const id = await publishEvent();
    // Giả lập sự kiện cũ gắn với g1
    await db.update(schema.privateEvents).set({ groupId: g1 }).where(eq(schema.privateEvents.id, id));
    ctx.advance(60_000);
    assert.deepEqual(ok(await get(c)).events, []);
    assert.equal((await play(c, id, join)).statusCode, 404);
    ok(await play(a, id, join));
    ok(await play(b, id, join));
    await db.update(schema.privateEventEntries).set({ score: 5 })
      .where(and(eq(schema.privateEventEntries.eventId, id), eq(schema.privateEventEntries.userId, a.userId)));
    await db.update(schema.privateEventEntries).set({ score: 4 })
      .where(and(eq(schema.privateEventEntries.eventId, id), eq(schema.privateEventEntries.userId, b.userId)));
    ctx.advance(60_000);
    await expectGone(c, id);
    await expectSeen(a, id, [4, 5]);
  } finally { await cleanup(); }
});

test('8. chặn hai chiều và rút lui: không thấy nhau ở cả V1, V2, V3', async () => {
  try {
    const a = await user('Alice'), b = await user('Binh'), c = await user('Cam');
    await makeGroup([a, b, c]);
    const id = await publishEvent();
    await entries(id, [[a, 5], [b, 4], [c, 3]]);
    ctx.advance(120_000);
    // A chặn B: cả hai chiều đều ẩn, C vẫn thấy cả hai
    await db.insert(schema.userBlocks).values({ blockerId: a.userId, blockedId: b.userId });
    await expectSeen(a, id, [3, 5]);
    await expectSeen(b, id, [3, 4]);
    await expectSeen(c, id, [3, 4, 5]);
    await db.delete(schema.userBlocks).where(and(
      eq(schema.userBlocks.blockerId, a.userId), eq(schema.userBlocks.blockedId, b.userId)));
    await expectSeen(a, id, [3, 4, 5]);
    // B rút lui: không còn trên bảng của ai
    ok(await play(b, id, { action: 'withdraw' }));
    await expectSeen(a, id, [3, 5]);
    await expectSeen(c, id, [3, 5]);
    await expectGone(b, id);
  } finally { await cleanup(); }
});
