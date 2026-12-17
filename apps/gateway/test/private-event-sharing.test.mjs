import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { testDbProvider } from './helpers.mjs';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';
import { member } from './social-helpers.mjs';

const group = randomUUID();
const env = { PRIVATE_EVENT_SHARING_ENABLED: "true", CHAT_ENABLED: 'true', PRIVATE_EVENTS_ENABLED: 'true', PRIVATE_EVENTS_GROUP_ID: group };
const words = (name) => Array.from({ length: 7 }, (_, i) => ({ vi: name + i, en: 'word' + i, reviewed: true }));
const release = (version) => ({ version, snapshot: { words: words('v' + version) }, manifest: {} });
const admin = '/admin/v1/private-events', learner = '/v1/private-events';
const ok = (r) => { assert.equal(r.statusCode, 200, r.body); return r.json(); };
const post = (who, url, payload, app = ctx.app) => app.inject({ method: 'POST', url, payload, headers: who.headers });
const get = (who, url = learner, app = ctx.app) => app.inject({ method: 'GET', url, headers: who.headers });
let ctx, db, editor, reviewer, owner, alice, bob, carol, outsider;
const draft = () => ({ title: 'Từ vựng', version: 1,
  startsAt: new Date(ctx.state.now + 60_000).toISOString(), endsAt: new Date(ctx.state.now + 120_000).toISOString() });
const play = (who, id, body) => post(who, learner + '/' + id, body);
const join = { action: 'join', consent: true };
const submit = (answers) => ({ action: 'submit', answers });
const move = (who, id, action) => post(who, admin + '/' + id, { action });

before(async () => {
  ctx = await makeAdminApp(env, { dbp: testDbProvider() });
  db = await ctx.db();
  const staff = async (name, role) => {
    const u = await registerUser(ctx, name);
    await grant(ctx, name, role);
    const auth = await enrollFully(ctx, name);
    return { ...u, headers: bearer(auth.accessToken) };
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

const prefs = learner + '/sharing';
const board = (id) => learner + '/' + id + '/board-v2';
const change = (id) => learner + '/' + id + '/sharing';
async function finished() {
  const { id } = ok(await post(editor, admin, draft()));
  ok(await move(editor, id, 'submit'));
  ok(await move(reviewer, id, 'approve'));
  ok(await move(reviewer, id, 'publish'));
  for (const p of [alice, bob, carol]) ok(await play(p, id, join));
  ctx.advance(60_000);
  for (const p of [alice, bob]) ok(await play(p, id, submit([1, 1, 1, 1, 1])));
  assert.equal((await get(alice, board(id))).statusCode, 404);
  ctx.advance(60_000);
  return id;
}
const own = async (p = alice) => ok(await get(p, prefs)).events[0];
const show = async (id) => {
  const { revision } = await own();
  return ok(await post(alice, change(id), { revision, chibi: 'braids' }));
};

test('V1 giữ bí danh; V2 chỉ chia sẻ sau xác nhận riêng, không đoán theo bí danh trùng', async () => {
  const id = await finished();
  const before = ok(await get(bob));
  assert.deepEqual(Object.keys(before.events[0].standings[0]).sort(), ['alias', 'mine', 'rank', 'score']);
  const first = await get(bob, board(id));
  assert.equal(first.headers['cache-control'], 'private, no-store');
  assert.deepEqual(ok(first).standings.map(r => r.identity), [null, null]);
  for (const staff of [reviewer, editor]) {
    assert.equal((await get(staff, board(id))).statusCode, 401);
    assert.equal((await get(staff, prefs)).statusCode, 401);
  }
  for (const who of [carol, outsider]) {
    assert.equal((await get(who, board(id))).statusCode, 404);
    assert.deepEqual(ok(await get(who, prefs)).events, []);
  }
  const a = await own(), b = await own(bob);
  assert.equal(a.chibi, null);
  assert.equal(a.name, 'Alice');
  assert.notEqual(a.revision, b.revision);
  assert.equal((await post(bob, change(id), { revision: a.revision, chibi: 'braids' })).statusCode, 409);
  for (const invalid of [{ name: 'Mismatch' }, { chibi: 'photo' }, { userId: bob.userId }, { photo: 'x' }]) {
    assert.equal((await post(alice, change(id), { revision: a.revision, chibi: 'bob', ...invalid })).statusCode, 400);
  }
  for (const p of [alice, bob]) await db.update(schema.privateEventEntries)
    .set({ anonymousId: '0ac0ffee' + randomUUID().slice(8) }).where(eq(schema.privateEventEntries.userId, p.userId));
  const old = ok(await get(bob));
  const grant = await show(id);
  assert.equal(grant.chibi, 'braids');
  const visible = ok(await get(bob, board(id))).standings;
  assert.equal(visible.length, 2);
  assert.deepEqual(visible.find(r => !r.mine).identity, { name: 'Alice', chibi: 'braids' });
  assert.equal(visible.find(r => r.mine).identity, null);
  assert.equal(visible[0].alias, visible[1].alias);
  assert.equal(visible[0].rank, visible[1].rank);
  assert.deepEqual(ok(await get(bob)), old);
  assert.doesNotMatch(JSON.stringify(visible), /@|photo|mailto|userId|eventId|token|http|revision|handle|Binh/i);
  const hide = ok(await post(alice, change(id), { revision: grant.revision, chibi: null }));
  assert.equal(hide.chibi, null);
  assert.equal((await post(alice, change(id), { revision: grant.revision, chibi: 'bob' })).statusCode, 409);
  assert.deepEqual(ok(await get(bob, board(id))).standings.map(r => r.identity), [null, null]);
  assert.deepEqual(ok(await get(bob)), old);
});

test('rút V1 xóa quyền; thay đổi vai trò, tuổi, chặn, tên không phục hồi đồng ý cũ', async () => {
  const id = await finished();
  const actor = alice.userId;
  const visible = async () => ok(await get(bob, board(id))).standings.find(r => !r.mine);
  const named = async (name) => db.update(schema.socialProfiles).set({ displayName: name })
    .where(eq(schema.socialProfiles.userId, actor));
  const age = async (value) => db.update(schema.users).set({ isAdult: value }).where(eq(schema.users.id, actor));
  for (const [deny, restore] of [
    [() => age(false), () => age(true)],
    [() => db.insert(schema.staffRoles).values({ userId: actor, role: 'support' }),
      () => db.delete(schema.staffRoles).where(eq(schema.staffRoles.userId, actor))],
    [() => db.insert(schema.userBlocks).values({ blockerId: actor, blockedId: bob.userId }),
      () => db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, actor))],
    [() => db.insert(schema.userBlocks).values({ blockerId: bob.userId, blockedId: actor }),
      () => db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockedId, actor))],
    [() => db.insert(schema.chatRestrictions).values({ userId: actor, reason: 'Test' }),
      () => db.update(schema.chatRestrictions).set({ liftedAt: ctx.clock() }).where(eq(schema.chatRestrictions.userId, actor))],
    [() => db.insert(schema.privateEventPreviews).values({ eventId: id, userId: actor }),
      () => db.delete(schema.privateEventPreviews).where(eq(schema.privateEventPreviews.userId, actor))]
  ]) {
    const prior = await show(id);
    await deny(); assert.equal(await visible(), undefined);
    await restore(); assert.equal((await visible()).identity, null);
    assert.equal((await post(alice, change(id), { revision: prior.revision, chibi: 'hat' })).statusCode, 409);
  }
  const grant = await show(id);
  await named('Tên mới');
  assert.equal((await visible()).identity, null);
  await named('Alice');
  assert.equal((await own()).chibi, null);
  assert.equal((await post(alice, change(id), { revision: grant.revision, chibi: 'pony' })).statusCode, 409);
  for (const name of ['0123456789', 'text@invalid.test', 'https://invalid.test', alice.handle]) {
    await named(name);
    const state = await own();
    assert.equal(state.name, null);
    assert.equal((await post(alice, change(id), { revision: state.revision, chibi: 'bob' })).statusCode, 409);
  }
  await named('Alice');
  await show(id);
  ok(await play(alice, id, { action: 'withdraw' }));
  assert.equal(await visible(), undefined);
  assert.equal((await get(alice, board(id))).statusCode, 404);
  assert.equal((await db.select().from(schema.privateEventSharing)).length, 0);
});

test('hai máy cùng ghi: chỉ một bật thành công; tắt thắng, mở lại máy chủ không hiện tên cũ', async () => {
  const id = await finished();
  const { revision } = await own();
  const pair = await Promise.all(['hat', 'bob'].map(chibi => post(alice, change(id), { revision, chibi })));
  assert.deepEqual(pair.map(r => r.statusCode).sort(), [200, 409]);
  assert.equal(ok(await post(alice, change(id), { revision, chibi: null })).chibi, null);
  assert.equal((await post(alice, change(id), { revision, chibi: 'bob' })).statusCode, 409);
  const prior = await show(id);
  const provider = { get: () => ctx.dbp.get(), close: async () => {} };
  for (const enabled of [false, true]) {
    const next = await makeAdminApp({ ...env, PRIVATE_EVENT_SHARING_ENABLED: String(enabled) }, { dbp: provider, startAt: ctx.state.now });
    try {
      const response = await get(bob, board(id), next.app);
      if (!enabled) {
        assert.equal(response.statusCode, 404);
        assert.equal((await get(alice, prefs, next.app)).statusCode, 404);
        assert.equal((await post(alice, change(id), { revision: prior.revision, chibi: 'hat' }, next.app)).statusCode, 404);
        assert.equal(ok(await get(alice, learner, next.app)).events[0].state, 'finalized');
      } else {
        assert.deepEqual(ok(response).standings.map(r => r.identity), [null, null]);
        assert.equal(ok(await get(alice, prefs, next.app)).events[0].chibi, null);
        assert.equal((await post(alice, change(id), { revision: prior.revision, chibi: 'hat' }, next.app)).statusCode, 409);
      }
    } finally { await next.close(); }
  }
});
