import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join as joinPath } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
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
const draft = (now) => ({ title: 'Từ vựng', version: 1,
  startsAt: new Date(now + 60_000).toISOString(), endsAt: new Date(now + 120_000).toISOString() });
const play = (who, id, body, app) => post(who, learner + '/' + id, body, app);
const join = { action: 'join', consent: true };
const submit = (answers) => ({ action: 'submit', answers });
const move = (who, id, action, app) => post(who, admin + '/' + id, { action }, app);

before(async () => {
  env.BLOB_DIR = await mkdtemp(joinPath(tmpdir(), 'event-chibi-'));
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
after(async () => {
  await ctx?.close();
  if (env.BLOB_DIR) await rm(env.BLOB_DIR, { recursive: true, force: true });
});

const prefs = learner + '/sharing';
const board = (id) => learner + '/' + id + '/board-v2';
const change = (id) => learner + '/' + id + '/sharing';
async function finished(session = ctx) {
  const { app } = session;
  const { id } = ok(await post(editor, admin, draft(session.state.now), app));
  ok(await move(editor, id, 'submit', app));
  ok(await move(reviewer, id, 'approve', app));
  ok(await move(reviewer, id, 'publish', app));
  for (const p of [alice, bob, carol]) ok(await play(p, id, join, app));
  session.advance(60_000);
  for (const p of [alice, bob]) ok(await play(p, id, submit([1, 1, 1, 1, 1]), app));
  assert.equal((await get(alice, board(id), app)).statusCode, 404);
  session.advance(60_000);
  return id;
}
const own = async (p = alice, app) => ok(await get(p, prefs, app)).events[0];
const show = async (id, app) => {
  const { revision } = await own(alice, app);
  return ok(await post(alice, change(id), { revision, chibi: 'braids' }, app));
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
        assert.equal((await get(alice, profilePrefs, next.app)).statusCode, 404);
        assert.equal((await get(bob, profileBoard(id), next.app)).statusCode, 404);
        assert.equal((await post(alice, profileChange(id), { revision: prior.revision, showProfile: true }, next.app)).statusCode, 404);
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

test('PostgreSQL: bật lần đầu và thu quyền đều dùng khóa ổn định của cùng tài khoản',
  { skip: !process.env.TEST_DATABASE_URL }, async t => {
    // Gateway riêng cho ca kiểm khóa; không thay hạn mức hay gộp lượt của ba ca trên.
    const session = await makeAdminApp(env, { dbp: { get: () => ctx.db(), close: async () => {} }, startAt: ctx.state.now });
    t.after(() => session.close());
    const { app } = session;
    const id = await finished(session);
    const actor = alice.userId;

    // Kiểm riêng từng đường ghi trên DB thử: khóa giữ bởi một kết nối độc lập thực sự chặn đường đó.
    // Không phụ thuộc thời điểm gửi hai request hay số mili giây trước khi thực thi.
    async function guarded(action) {
      let pending;
      try {
        await db.transaction(async tx => {
          const [{ pid }] = await tx.select({ pid: sql`pg_backend_pid()` }).from(schema.users)
            .where(eq(schema.users.id, actor)).for('no key update');
          let settled = false;
          pending = Promise.resolve().then(action).finally(() => { settled = true; });
          pending.catch(() => {});
          const end = Date.now() + 5000;
          do {
            const [{ waiting }] = await db.execute(sql`SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND ${pid} = ANY(pg_blocking_pids(pid))
            ) AS waiting`);
            if (waiting) return;
            await delay(20);
          } while (!settled && Date.now() < end);
          assert.fail('đường ghi phải đợi khóa tài khoản');
        });
      } finally {
        // Trả khóa ngay cả khi assert thất bại; không để kết nối chạy lạc khỏi ca thử.
        await pending;
      }
      return pending;
    }

    assert.equal((await db.select().from(schema.privateEventSharing)).length, 0);
    await guarded(() => db.insert(schema.chatRestrictions).values({ userId: actor, reason: 'Kiểm thử' }).execute());
    await db.update(schema.chatRestrictions).set({ liftedAt: session.clock() }).where(eq(schema.chatRestrictions.userId, actor));
    assert.deepEqual(ok(await get(bob, board(id), app)).standings.map(r => r.identity), [null, null]);

    const { revision } = await own(alice, app);
    const choice = ok(await guarded(() => post(alice, change(id), { revision, chibi: 'hat' }, app)));
    assert.equal(choice.chibi, 'hat');
    assert.deepEqual(ok(await get(bob, board(id), app)).standings.find(row => !row.mine).identity, { name: 'Alice', chibi: 'hat' });
  });

const profilePrefs = learner + '/sharing-v3';
const profileBoard = (id) => learner + '/' + id + '/board-v3';
const profileChange = (id) => learner + '/' + id + '/sharing-v3';
const picture = Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(70, 5)]).toString('base64');
async function profileEvent(t) {
  // Mỗi tình huống có Gateway riêng để không dùng chung hạn mức với các ca V1/V2.
  const session = await makeAdminApp(env, { dbp: { get: () => ctx.db(), close: async () => {} }, startAt: ctx.state.now });
  t.after(() => session.close());
  const { app } = session;
  const id = await finished(session);
  return {
    id, app, session,
    read: async () => ok(await get(bob, profileBoard(id), app)).standings.find(r => !r.mine),
    profile: async () => ok(await get(alice, profilePrefs, app)).events[0],
    setProfile: (revision, showProfile) => post(alice, profileChange(id), { revision, showProfile }, app),
    save: chibi => app.inject({ method: 'PUT', url: '/v1/me/avatar', headers: alice.headers,
      payload: { image: picture, ...(chibi === undefined ? {} : { chibi }) } }),
    erase: () => app.inject({ method: 'DELETE', url: '/v1/me/avatar', headers: alice.headers })
  };
}

test('V3: dùng chibi đã lưu, không chọn lại, không dùng ảnh tải lên, không gán đồng ý V2 cho Hồ sơ', async t => {
  const { id, app, read, profile, setProfile, save, erase } = await profileEvent(t);
  const points = (await read()).score;
  const legacy = await show(id, app);
  assert.equal((await profile()).mode, 'legacy');
  assert.equal((await read()).identity, null);
  assert.equal((await setProfile(legacy.revision, true)).statusCode, 409);
  assert.equal((await save()).statusCode, 204);
  const old = await profile();
  assert.equal(old.avatar, null);
  assert.equal((await save('63423101')).statusCode, 204);
  assert.equal((await setProfile(old.revision, true)).statusCode, 409);
  const first = await profile();
  assert.equal(first.avatar, '63423101');
  assert.equal((await read()).identity, null);
  assert.equal((await post(alice, profileChange(id), { revision: first.revision, showProfile: true, avatar: '63423101' }, app)).statusCode, 400);
  assert.equal((await post(bob, profileChange(id), { revision: first.revision, showProfile: true }, app)).statusCode, 409);
  const shared = ok(await setProfile(first.revision, true));
  assert.equal(shared.mode, 'profile');
  assert.deepEqual((await read()).identity, { name: 'Alice', avatar: '63423101' });
  assert.equal(ok(await get(bob, board(id), app)).standings.find(r => !r.mine).identity, null);
  assert.equal((await get(alice, prefs, app)).statusCode, 409, 'không báo sai là đã ẩn trên bản cũ');
  assert.equal((await get(bob, profileBoard(id), app)).headers['cache-control'], 'private, no-store');
  assert.equal((await get(outsider, profileBoard(id), app)).statusCode, 404);
  assert.equal((await get(carol, profileBoard(id), app)).statusCode, 404);
  assert.equal((await get(bob, '/v1/users/' + alice.userId + '/avatar', app)).statusCode, 404);
  assert.equal((await save('72401110')).statusCode, 204);
  assert.deepEqual((await read()).identity, { name: 'Alice', avatar: '72401110' });
  assert.equal((await save('https://example.org')).statusCode, 400);
  assert.equal((await save('78123108')).statusCode, 400);
  assert.deepEqual((await read()).identity, { name: 'Alice', avatar: '72401110' });
  assert.equal((await save()).statusCode, 204);
  assert.deepEqual((await read()).identity, { name: 'Alice', avatar: null });
  assert.equal((await save('31210100')).statusCode, 204);
  assert.equal((await erase()).statusCode, 204);
  assert.deepEqual((await read()).identity, { name: 'Alice', avatar: null });
  assert.equal(ok(await setProfile(shared.revision, false)).mode, 'alias');
  assert.equal((await read()).identity, null);
  assert.equal((await read()).score, points);
  assert.equal((await setProfile(shared.revision, true)).statusCode, 409);
});

test('V3: ẩn sau chặn/gỡ, đổi tên hay rút bài; ứng dụng cũ vẫn thu quyền được', async t => {
  const { id, app, read, profile, setProfile } = await profileEvent(t);
  const grant = async () => ok(await setProfile((await profile()).revision, true));
  const actor = alice.userId;
  const legacy = await own(alice, app);
  await grant();
  assert.equal((await read()).identity.name, 'Alice');
  assert.equal(ok(await post(alice, change(id), { revision: legacy.revision, chibi: null }, app)).chibi, null);
  assert.equal((await read()).identity, null);
  const shared = await grant();
  await db.insert(schema.userBlocks).values({ blockerId: actor, blockedId: bob.userId });
  assert.equal(await read(), undefined);
  await db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, actor));
  assert.equal((await read()).identity, null);
  assert.equal((await setProfile(shared.revision, true)).statusCode, 409);
  const named = await grant();
  for (const name of ['Tên mới', 'Alice']) {
    await db.update(schema.socialProfiles).set({ displayName: name }).where(eq(schema.socialProfiles.userId, actor));
    assert.equal((await read()).identity, null);
  }
  assert.equal((await setProfile(named.revision, true)).statusCode, 409);
  await grant();
  ok(await play(alice, id, { action: 'withdraw' }, app));
  assert.equal(await read(), undefined);
  assert.equal((await get(alice, profileBoard(id), app)).statusCode, 404);
});

test('V2 vẫn quản lý được các sự kiện khác khi một bảng đang theo Hồ sơ V3', async t => {
  const { id, app, session, profile, setProfile } = await profileEvent(t);
  const state = await profile();
  assert.equal(ok(await setProfile(state.revision, true)).mode, 'profile');
  const other = await finished(session);
  const old = ok(await get(alice, prefs, app)).events;
  assert.deepEqual(old.map(e => e.id), [other]);
  assert.equal((await show(other, app)).chibi, 'braids');
  const both = ok(await get(alice, profilePrefs, app)).events;
  assert.equal(both.find(e => e.id === id).mode, 'profile');
  assert.equal(both.find(e => e.id === other).mode, 'legacy');
  assert.equal((await get(bob, profileBoard(id), app)).statusCode, 200);
});
