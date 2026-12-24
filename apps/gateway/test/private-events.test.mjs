import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, like, or } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { testDbProvider } from './helpers.mjs';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';
import { member } from './social-helpers.mjs';

const group = randomUUID();
const env = { CHAT_ENABLED: 'true', PRIVATE_EVENTS_ENABLED: 'true' };
const words = (name) => Array.from({ length: 7 }, (_, i) => ({ vi: name + i, en: 'word' + i, reviewed: true }));
const release = (version) => ({ version, snapshot: { words: words('v' + version) }, manifest: {} });
const admin = '/admin/v1/private-events', learner = '/v1/private-events';
const ok = (r) => { assert.equal(r.statusCode, 200, r.body); return r.json(); };
const post = (who, url, payload, app = ctx.app) => app.inject({ method: 'POST', url, payload, headers: who.headers });
const get = (who, url = learner, app = ctx.app) => app.inject({ method: 'GET', url, headers: who.headers });
const active = async (who) => ok(await get(who)).events[0];
let ctx, db, editor, reviewer, owner, alice, bob, carol, outsider;
const draft = () => ({ title: 'Từ vựng', version: 1,
  startsAt: new Date(ctx.state.now + 60_000).toISOString(), endsAt: new Date(ctx.state.now + 120_000).toISOString() });
const audits = () => db.select().from(schema.adminAuditLog).where(like(schema.adminAuditLog.action, 'event.%'));
const play = (who, id, body) => post(who, learner + '/' + id, body);
const join = { action: 'join', consent: true };
const submit = (answers) => ({ action: 'submit', answers });
const move = (who, id, action) => post(who, admin + '/' + id, { action });

before(async () => {
  ctx = await makeAdminApp(env, { dbp: testDbProvider() });
  db = await ctx.db();
  // Nhân sự là tài khoản quản trị riêng (spec 2026-12-21), không phải người học
  const staff = async (name, role) => {
    const { userId } = await grant(ctx, name, role);
    const auth = await enrollFully(ctx, name);
    return { userId, headers: bearer(auth.accessToken) };
  };
  editor = await staff('ed.demo', 'editor');
  reviewer = await staff('rev.demo', 'reviewer');
  owner = await staff('owner.demo', 'owner');
  const user = (name) => member({ ...ctx, clock: { now: ctx.clock() },
    call: (who, method, url, payload) => ctx.app.inject({ headers: who.headers, method, url, payload }) }, name);
  alice = await user('Alice'); bob = await user('Binh'); carol = await user('Cam'); outsider = await user('Dao');
  await db.insert(schema.conversations).values({ id: group, kind: 'group', title: 'Nhóm thử', lastSeq: 1 });
  for (const p of [alice, bob, carol]) {
    await db.insert(schema.conversationMembers).values({ conversationId: group, userId: p.userId,
      joinedAt: new Date(ctx.state.now - 1000), role: p === alice ? 'owner' : 'member' });
  }
});
beforeEach(async () => {
  await db.delete(schema.privateEvents);
  await db.delete(schema.contentReleases);
  await db.insert(schema.contentReleases).values(release(1));
});
after(async () => ctx?.close());

test('cờ tắt: cả API trực tiếp đều 404, không đổi dữ liệu', async () => {
  const original = ok(await post(editor, admin, draft()));
  const n = (await audits()).length;
  for (const override of [{ PRIVATE_EVENTS_ENABLED: 'false' }, { CHAT_ENABLED: 'false' }]) {
    const off = await makeAdminApp({ ...env, ...override }, { dbp: ctx.dbp });
    try {
      assert.equal((await get(editor, admin, off.app)).statusCode, 404);
      assert.equal((await post(editor, admin, draft(), off.app)).statusCode, 404);
      assert.equal((await get(alice, learner, off.app)).statusCode, 404);
      assert.equal((await post(alice, learner + '/' + original.id, join, off.app)).statusCode, 404);
    } finally { await off.app.close(); }
  }
  assert.equal((await audits()).length, n);
  assert.equal((await db.select().from(schema.privateEventEntries)).length, 0);
  assert.deepEqual(await db.select().from(schema.privateEventPreviews), []);
});

test('phân quyền và nhật ký: không tự duyệt hay phát hành, kể cả owner; không sửa bước đã chốt', async () => {
  const n = (await audits()).length;
  const row = ok(await post(owner, admin, draft()));
  assert.equal(row.state, 'draft');
  assert.equal(row.questions.length, 5);
  assert.equal((await move(owner, row.id, 'publish')).statusCode, 409);
  ok(await move(owner, row.id, 'submit'));
  assert.equal((await move(owner, row.id, 'approve')).statusCode, 403);
  assert.equal((await move(editor, row.id, 'approve')).statusCode, 403);
  assert.equal(ok(await move(reviewer, row.id, 'approve')).state, 'approved');
  assert.equal((await move(owner, row.id, 'publish')).statusCode, 403);
  const logs = (await audits()).slice(n);
  assert.equal(logs.length, 3);
  assert.doesNotMatch(JSON.stringify(logs), /Từ vựng|correct|questions/);
  assert.equal((await get(editor, admin)).headers['cache-control'], 'no-store');
  ok(await get(editor, admin)); // tải lại không ghi dấu trùng
  const marks = await db.select().from(schema.privateEventPreviews);
  assert.equal(marks.length, 2);
  assert.deepEqual(marks.map((m) => m.adminId).sort(), [reviewer.userId, editor.userId].sort());
  assert.deepEqual(await db.select().from(schema.privateEventEntries), []);
  assert.deepEqual(ok(await get(alice)).events, []);
});

test('thêm người vào nhóm sau khi phát hành không có vé', async () => {
  const { addMembers } = await import('../dist/services/chat/groups/quan-ly.js');
  const { InMemoryBus } = await import('../dist/services/realtime/RealtimeBus.js');
  const { befriend } = await import('./social-helpers.mjs');
  const { id } = ok(await post(editor, admin, draft()));
  ok(await move(editor, id, 'submit'));
  ok(await move(reviewer, id, 'approve'));
  ok(await move(reviewer, id, 'publish'));
  // outsider chỉ thuộc nhóm này, và được thêm SAU giờ phát hành.
  const friendshipId = await befriend({ call: (who, method, url, payload) =>
    ctx.app.inject({ headers: who.headers, method, url, payload }) }, alice, outsider);
  try {
    ctx.advance(1_000);
    await addMembers(db, new InMemoryBus(), alice.userId, group, [outsider.userId], { now: ctx.clock() });
    assert.equal((await active(alice)).state, 'invited');
    assert.equal((await play(outsider, id, join)).statusCode, 404);
    assert.deepEqual(ok(await get(outsider)).events, []);
  } finally {
    await db.delete(schema.conversationMembers).where(eq(schema.conversationMembers.userId, outsider.userId));
    await db.delete(schema.friendships).where(eq(schema.friendships.id, friendshipId));
    await db.delete(schema.friendRequests).where(or(
      and(eq(schema.friendRequests.fromUserId, alice.userId), eq(schema.friendRequests.toUserId, outsider.userId)),
      and(eq(schema.friendRequests.fromUserId, outsider.userId), eq(schema.friendRequests.toUserId, alice.userId))
    ));
  }
});

test('dấu "đã xem đáp án" ghi cho tài khoản quản trị riêng, không đụng người học', async () => {
  const { staffEvents } = await import('../dist/services/social/privateEvents.js');
  const { id } = ok(await post(editor, admin, draft()));
  ok(await move(editor, id, 'submit'));
  ok(await move(reviewer, id, 'approve'));
  ok(await move(reviewer, id, 'publish'));
  ctx.advance(60_000);
  for (const p of [alice, bob]) {
    ok(await play(p, id, join));
    ok(await play(p, id, submit([0,0,0,0,0])));
  }
  const seen = await staffEvents(db, owner.userId, ctx.clock());
  assert.equal(typeof seen.events[0].questions[0].correct, 'number');
  const marks = await db.select().from(schema.privateEventPreviews).where(eq(schema.privateEventPreviews.eventId, id));
  assert.ok(marks.some((m) => m.adminId === owner.userId));
  assert.ok(marks.every((m) => ![alice.userId, bob.userId, carol.userId].includes(m.adminId)));
  ctx.advance(60_000);
  assert.equal((await active(alice)).standings.length, 2);
});

test('nhân sự cũ được migration 0025 giữ nguyên id: đã xem đáp án thì tài khoản học cùng id không thi, không lên bảng', async () => {
  const { id } = ok(await post(editor, admin, draft()));
  ok(await move(editor, id, 'submit'));
  ok(await move(reviewer, id, 'approve'));
  ok(await move(reviewer, id, 'publish'));
  ctx.advance(60_000);
  for (const p of [alice, bob]) {
    ok(await play(p, id, join));
    ok(await play(p, id, submit([0,0,0,0,0])));
  }
  // Giả lập nhân sự cũ: tài khoản quản trị trùng id với tài khoản học (như migration 0025 chuyển)
  await db.insert(schema.adminAccounts).values({ id: carol.userId, username: 'cam.cu', passwordHash: 'h' });
  await db.insert(schema.privateEventPreviews).values({ eventId: id, adminId: carol.userId });
  try {
    assert.equal((await play(carol, id, join)).statusCode, 404);
    assert.deepEqual(ok(await get(carol)).events, []);
    // Vai trò còn (tài khoản quản trị trùng id) cũng chặn tranh điểm
    await db.insert(schema.adminAccounts).values({ id: bob.userId, username: 'binh.cu', passwordHash: 'h' });
    await db.insert(schema.staffRoles).values({ adminId: bob.userId, role: 'editor' });
    ctx.advance(60_000);
    assert.equal((await active(alice)).standings.length, 1);
  } finally {
    await db.delete(schema.adminAccounts).where(eq(schema.adminAccounts.id, carol.userId));
    await db.delete(schema.adminAccounts).where(eq(schema.adminAccounts.id, bob.userId));
  }
});

test('giải tán nhóm giữ bằng chứng chat, xóa sự kiện cũ của nhóm, giữ sự kiện chung và điểm', async () => {
  const { dissolveConversation } = await import('../dist/services/chat/groups/quan-ly.js');
  const { staffEvents } = await import('../dist/services/social/privateEvents.js');
  const held = randomUUID();
  const oldId = randomUUID();
  const common = ok(await post(editor, admin, draft()));
  const [source] = await db.select().from(schema.privateEvents).where(eq(schema.privateEvents.id, common.id));
  await db.insert(schema.conversations).values({ id: held, kind: 'group', title: 'Nhóm có bằng chứng', lastSeq: 1 });
  await db.insert(schema.conversationMembers).values({ conversationId: held, userId: alice.userId, role: 'owner' });
  await db.insert(schema.chatAttachments).values({ conversationId: held, blobKey: 'chat/' + held + '/proof.webp',
    media: 'image', contentType: 'image/webp', bytes: 100, pinnedByReport: true });
  await db.insert(schema.privateEvents).values({ ...source, id: oldId, groupId: held, state: 'published', publishedSeq: 1, publishedAt: ctx.clock() });
  await db.insert(schema.privateEventEntries).values([
    { eventId: oldId, userId: alice.userId, score: 5 },
    { eventId: common.id, userId: alice.userId, score: 4 }
  ]);
  try {
    assert.equal((await staffEvents(db, editor.userId, ctx.clock())).events.length, 2);
    assert.equal(await db.transaction((tx) => dissolveConversation(tx, held, ctx.clock())), false);
    assert.equal((await db.select().from(schema.chatAttachments).where(eq(schema.chatAttachments.conversationId, held))).length, 1);
    assert.equal((await db.select().from(schema.privateEvents).where(eq(schema.privateEvents.groupId, held))).length, 0);
    assert.equal((await db.select().from(schema.privateEventEntries).where(eq(schema.privateEventEntries.eventId, oldId))).length, 0);
    const kept = await db.select().from(schema.privateEvents).where(eq(schema.privateEvents.id, common.id));
    assert.equal(kept.length, 1);
    assert.equal(kept[0].groupId, null);
    assert.equal((await db.select().from(schema.privateEventEntries).where(eq(schema.privateEventEntries.eventId, common.id))).length, 1);
    const remaining = await staffEvents(db, editor.userId, ctx.clock());
    assert.deepEqual(remaining.events.map((e) => e.id), [common.id]);
  } finally {
    await db.delete(schema.privateEvents).where(eq(schema.privateEvents.id, common.id));
    await db.delete(schema.chatAttachments).where(eq(schema.chatAttachments.conversationId, held));
    await db.delete(schema.conversationMembers).where(eq(schema.conversationMembers.conversationId, held));
    await db.delete(schema.conversations).where(eq(schema.conversations.id, held));
  }
});

test('hai thành viên: chốt đề và thời gian, gửi lại, đồng hạng, không XP và thu hồi quyền', async () => {
  const xp = await db.select().from(schema.xpEvents);
  assert.equal((await post(editor, admin, { ...draft(), version: 99 })).statusCode, 409);
  assert.equal((await post(editor, admin, { ...draft(), endsAt: ctx.clock().toISOString() })).statusCode, 400);
  const event = ok(await post(editor, admin, draft()));
  const id = event.id;
  ok(await move(editor, id, 'submit'));
  ok(await move(reviewer, id, 'approve'));
  const scheduled = ok(await move(reviewer, id, 'publish'));
  assert.equal(scheduled.state, 'scheduled');
  assert.equal((await move(reviewer, id, 'publish')).statusCode, 409);
  assert.equal((await get(alice)).headers['cache-control'], 'private, no-store');
  assert.deepEqual(ok(await get(outsider)).events, []);
  assert.equal((await play(outsider, id, join)).statusCode, 404);
  assert.equal((await play(alice, id, { action: 'join', consent: false })).statusCode, 400);
  assert.equal((await play(alice, id, submit([0,0,0,0,0]))).statusCode, 409);
  assert.equal(ok(await play(alice, id, join)).state, 'waiting');
  await db.insert(schema.contentReleases).values(release(2));
  ctx.advance(60_000);
  const a = await active(alice);
  const b = ok(await play(bob, id, join));
  assert.equal(a.state, 'play');
  assert.deepEqual(a.questions, b.questions);
  assert.equal(a.version, 1);
  assert.doesNotMatch(JSON.stringify(a), /correct|userId|rank|score/);
  assert.equal((await play(alice, id, { action: 'submit', score: 5 })).statusCode, 400);
  const keys = event.questions.map((q) => q.correct);
  const sent = await Promise.all([play(alice, id, submit(keys)), play(alice, id, submit(keys)), play(bob, id, submit(keys))]);
  for (const item of sent) assert.equal(ok(item).state, 'submitted');
  ok(await play(alice, id, submit(keys.map((x) => (x + 1) % 4))));
  ok(await play(carol, id, join));
  ok(await play(carol, id, submit([0,1,2,3,0])));
  ok(await play(carol, id, { action: 'withdraw' }));
  assert.equal((await play(carol, id, join)).statusCode, 409);
  assert.equal((await active(alice)).standings, undefined);
  ctx.advance(60_000);
  assert.equal((await play(alice, id, submit(keys))).statusCode, 409);
  const board = await active(alice);
  assert.equal(board.state, 'finalized');
  assert.deepEqual(board.standings.map((x) => [x.score, x.rank]), [[5, 1], [5, 1]]);
  assert.equal(board.standings.filter((x) => x.mine).length, 1);
  assert.doesNotMatch(JSON.stringify(board), /Alice|Binh|Cam|userId|correct|questions/);
  assert.equal((await active(carol))?.standings, undefined);
  assert.deepEqual(await db.select().from(schema.xpEvents), xp);
  await db.insert(schema.userBlocks).values({ blockerId: alice.userId, blockedId: bob.userId });
  for (const p of [alice,bob]) assert.ok(!(await active(p))?.standings?.some((r) => !r.mine));
  await db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, alice.userId));
  await db.insert(schema.chatRestrictions).values({ userId: bob.userId, reason: 'test' });
  assert.deepEqual(ok(await get(bob)).events, []);
  assert.equal((await active(alice)).standings.length, 1);
  await db.delete(schema.chatRestrictions).where(eq(schema.chatRestrictions.userId, bob.userId));
  const where = and(eq(schema.conversationMembers.conversationId, group), eq(schema.conversationMembers.userId, bob.userId));
  await db.update(schema.conversationMembers).set({ leftAt: ctx.clock() }).where(where);
  assert.deepEqual(ok(await get(bob)).events, []);
  await db.update(schema.conversationMembers).set({ leftAt: null, joinedAt: ctx.clock() }).where(where);
  assert.deepEqual(ok(await get(bob)).events, []);
  await db.delete(schema.users).where(eq(schema.users.id, bob.userId));
  assert.equal((await db.select().from(schema.privateEventEntries).where(eq(schema.privateEventEntries.userId, bob.userId))).length, 0);
  const { sweepPrivateEvents } = await import('../dist/services/social/privateEvents.js');
  const sweep = sweepPrivateEvents(ctx.dbp, false);
  const expiry = new Date(Date.parse(event.endsAt) + 86_400_000);
  await sweep(new Date(expiry.getTime() - 1));
  assert.ok((await db.select().from(schema.privateEvents)).length > 0);
  await sweep(expiry);
  assert.deepEqual(await db.select().from(schema.privateEvents), []);
  assert.deepEqual(await db.select().from(schema.privateEventEntries), []);
  assert.deepEqual(await db.select().from(schema.privateEventPreviews), []);
});

test('không nhận nhóm quá 20 người', async () => {
  const saved = ok(await post(editor, admin, draft()));
  ok(await move(editor, saved.id, 'submit'));
  ok(await move(reviewer, saved.id, 'approve'));
  ok(await move(reviewer, saved.id, 'publish'));
  const extra = (await db.insert(schema.users).values(Array.from({ length: 19 }, () => ({}))).returning({ id: schema.users.id }))
    .map(({ id }) => id);
  try {
    await db.insert(schema.conversationMembers).values(extra.map((id) => ({ conversationId: group, userId: id })));
    assert.deepEqual(ok(await get(alice)).events, []);
    assert.equal((await play(alice, saved.id, join)).statusCode, 404);
    // Soạn nháp không còn xét nhóm nên vẫn thành công dù nhóm quá 20 người.
    assert.equal((await post(editor, admin, draft())).statusCode, 200);
  } finally {
    await db.delete(schema.conversationMembers).where(inArray(schema.conversationMembers.userId, extra));
    await db.delete(schema.users).where(inArray(schema.users.id, extra));
  }
});
