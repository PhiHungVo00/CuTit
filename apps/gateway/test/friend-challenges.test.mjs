import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { randomBytes } from 'node:crypto';
import { makeApp, testDbProvider } from './helpers.mjs';
import { member, befriend } from './social-helpers.mjs';

// Mỗi tệp có DB riêng, kể cả khi dùng TEST_DATABASE_URL. Khởi động lại với cùng DB và khóa thử để kiểm gửi lại.
const secret = randomBytes(32).toString('hex');
async function boot(env, dbp = testDbProvider(), clock = { now: new Date('2026-11-26T08:00:00Z') }) {
  const app = await makeApp({
    AUTH_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '100000', FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '1000',
    JWT_SECRET: secret, ...env
  }, { db: dbp, clock: () => new Date(clock.now) });
  return {
    app, dbp, clock, db: () => dbp.get(),
    call: (u, method, path, payload) => app.inject({ method, url: path, headers: u.headers, payload }),
    async close() { await app.close(); await dbp.close(); }
  };
}

const url = '/v1/friend-challenges';
const get = (ctx, user) => ctx.call(user, 'GET', url);
const post = (ctx, user, id, body) => ctx.call(user, 'POST', url + '/' + id, body);
const ok = (r) => {
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
};
const choices = [0, 1, 2, 3, 0];
const words = (prefix) => Array.from({ length: 7 }, (_, i) => ({ reviewed: true, vi: prefix + i, en: 'value' + i }));
const published = (version, rows) => ({ version, snapshot: { words: rows }, manifest: {} });
const enabled = { CHAT_ENABLED: 'true', FRIEND_CHALLENGES_ENABLED: 'true' };

let ctx, db, a, b, stranger, id;
before(async () => {
  ctx = await boot(enabled);
  db = await ctx.db();
  a = await member(ctx, 'Alice');
  b = await member(ctx, 'Binh');
  stranger = await member(ctx, 'Nga');
  id = await befriend(ctx, a, b);
});
after(async () => ctx?.close());
beforeEach(async () => {
  await db.delete(schema.friendChallenges);
  await db.delete(schema.contentReleases);
});

test('feature off by default and when chat is disabled', async () => {
  for (const env of [{}, { ...enabled, CHAT_ENABLED: 'false' }]) {
    const off = await boot(env);
    try {
      const user = await member(off, 'Guest', { guest: true });
      assert.equal((await get(off, user)).statusCode, 404);
      assert.equal((await post(off, user, id, { action: 'invite' })).statusCode, 404);
    } finally {
      await off.close();
    }
  }
});

test('only eligible participants can play; unavailable or ambiguous approved content fails closed', async () => {
  assert.equal((await ctx.app.inject({ method: 'GET', url })).statusCode, 401);
  // Khách bị chặn hẳn; tài khoản chưa có tên bạn bè phải đặt tên trước.
  for (const [opts, status] of [[{ guest: true }, 403], [{}, 409]]) {
    const other = await member(ctx, 'An', { ...opts, handle: null });
    assert.equal((await get(ctx, other)).statusCode, status);
  }
  assert.equal((await post(ctx, stranger, id, { action: 'invite' })).statusCode, 404);
  assert.equal((await post(ctx, a, 'bad-id', { action: 'invite' })).statusCode, 400);
  assert.equal((await post(ctx, a, id, { action: 'invite' })).statusCode, 409);
  await db.insert(schema.contentReleases).values(published(1, [
    ...words('c').slice(0, 4), { vi: 'C0', en: 'ambiguous', reviewed: true },
    { vi: 'd', en: 'VALUE1', reviewed: true }, { vi: 'draft', en: 'bad', reviewed: false }
  ]));
  assert.equal((await post(ctx, a, id, { action: 'invite' })).statusCode, 409);
  assert.deepEqual(ok(await get(ctx, a)), { rounds: [] });
});

test('same approved questions after republish, no answer leaks, two independent scores, no XP', async () => {
  const priorXP = await db.select().from(schema.xpEvents);
  await db.insert(schema.contentReleases).values(published(2, [...words('c'), { vi: 'draft', en: 'bad', reviewed: false }]));
  const invite = ok(await post(ctx, a, id, { action: 'invite' }));
  const { roundId } = invite;
  assert.equal(invite.version, 2);
  assert.equal(invite.state, 'outgoing');
  assert.equal('questions' in invite, false);
  assert.equal((await post(ctx, b, id, { action: 'invite' })).statusCode, 409);
  assert.equal((await post(ctx, a, id, { action: 'accept', roundId })).statusCode, 409);
  assert.equal((await post(ctx, a, id, { action: 'submit', roundId, answers: choices })).statusCode, 409);
  assert.equal((await post(ctx, stranger, id, { action: 'accept', roundId })).statusCode, 404);
  assert.deepEqual(ok(await get(ctx, stranger)), { rounds: [] });
  const incoming = await get(ctx, b);
  assert.match(incoming.headers['cache-control'], /no-store/);
  assert.deepEqual(ok(incoming).rounds, [{ ...invite, state: 'incoming' }]);
  await db.insert(schema.contentReleases).values(published(3, words('new')));
  const play = ok(await post(ctx, b, id, { action: 'accept', roundId }));
  assert.equal(play.state, 'play');
  assert.equal(play.questions.length, 5);
  assert.equal(new Set(play.questions.map((q) => q.prompt)).size, 5);
  assert.deepEqual(ok(await get(ctx, a)).rounds, [play]);
  const right = play.questions.map((q) => {
    assert.deepEqual(Object.keys(q).sort(), ['options', 'prompt']);
    assert.match(q.prompt, /^c[0-6]$/);
    assert.equal(new Set(q.options).size, 4);
    assert.ok(q.options.every((v) => /^value[0-6]$/.test(v)));
    const at = q.options.indexOf('value' + q.prompt.slice(1));
    assert.notEqual(at, -1);
    return at;
  });
  const wrong = right.map((v) => (v + 1) % 4);
  const submit = (answers) => ({ action: 'submit', roundId, answers });
  for (const body of [submit([1]), submit([0, 1, 2, 3, 4]), { ...submit(right), score: 5 }, { ...submit(right), userId: a.userId }]) {
    assert.equal((await post(ctx, b, id, body)).statusCode, 400);
  }
  assert.deepEqual(ok(await post(ctx, b, id, submit(wrong))), { ...invite, state: 'waiting' });
  assert.deepEqual(ok(await get(ctx, a)).rounds, [play]);
  assert.deepEqual(ok(await post(ctx, b, id, submit(right))), { ...invite, state: 'waiting' });
  assert.deepEqual(ok(await post(ctx, a, id, submit(right))), { ...invite, state: 'result', mine: 5, theirs: 0 });
  assert.deepEqual(ok(await get(ctx, b)).rounds, [{ ...invite, state: 'result', mine: 0, theirs: 5 }]);
  assert.equal((await post(ctx, a, id, { action: 'decline', roundId })).statusCode, 409);
  assert.deepEqual(await db.select().from(schema.xpEvents), priorXP);
});

test('24h boundary, stale actions, concurrent invites, withdrawal and no re-invite spam', async () => {
  await db.insert(schema.contentReleases).values(published(3, words('new')));
  const old = ok(await post(ctx, a, id, { action: 'invite' }));
  ctx.clock.now = new Date(old.expiresAt);
  assert.deepEqual(ok(await get(ctx, b)), { rounds: [] });
  const invites = await Promise.all([a, a].map((u) => post(ctx, u, id, { action: 'invite' })));
  assert.deepEqual(ok(invites[0]), ok(invites[1]));
  const fresh = ok(invites[0]);
  assert.notEqual(fresh.roundId, old.roundId);
  assert.equal(fresh.version, 3);
  assert.equal((await post(ctx, b, id, { action: 'accept', roundId: old.roundId })).statusCode, 409);
  const { roundId } = fresh;
  ok(await post(ctx, b, id, { action: 'accept', roundId }));
  ok(await post(ctx, a, id, { action: 'submit', roundId, answers: choices }));
  assert.equal(ok(await post(ctx, b, id, { action: 'decline', roundId })).state, 'closed');
  assert.equal((await post(ctx, a, id, { action: 'invite' })).statusCode, 409);
  assert.equal((await post(ctx, a, id, { action: 'submit', roundId, answers: choices })).statusCode, 409);
  const [row] = await db.select().from(schema.friendChallenges).where(eq(schema.friendChallenges.friendshipId, id));
  assert.equal(row.scoreA, null);
  assert.equal(row.scoreB, null);
});

test('simultaneous submissions produce one result; a declined invitation remains closed', async () => {
  await db.insert(schema.contentReleases).values(published(1, words('c')));
  const { roundId } = ok(await post(ctx, a, id, { action: 'invite' }));
  ok(await post(ctx, b, id, { action: 'accept', roundId }));
  const send = (u) => post(ctx, u, id, { action: 'submit', roundId, answers: choices });
  const replies = await Promise.all([send(a), send(b), send(a)]);
  assert.deepEqual([...new Set(replies.map((r) => ok(r).state))].sort(), ['result', 'waiting']);
  const result = ok(await get(ctx, b)).rounds[0];
  assert.equal(result.mine, result.theirs);
  assert.deepEqual(ok(await get(ctx, a)).rounds[0], result);
  ctx.clock.now = new Date(result.expiresAt);
  const next = ok(await post(ctx, b, id, { action: 'invite' }));
  assert.equal(ok(await post(ctx, a, id, { action: 'decline', roundId: next.roundId })).state, 'closed');
  assert.equal((await post(ctx, a, id, { action: 'accept', roundId: next.roundId })).statusCode, 409);
});

test('restart: retries never change the pinned round, alter scores or shift the 24h deadline', async () => {
  await db.insert(schema.contentReleases).values(published(1, words('c')));
  const first = ok(await post(ctx, a, id, { action: 'invite' }));
  const { roundId } = first;
  const accept = { action: 'accept', roundId };
  const play = ok(await post(ctx, b, id, accept));
  assert.deepEqual(ok(await post(ctx, b, id, accept)), play);
  const submit = { action: 'submit', roundId, answers: choices };
  const waiting = ok(await post(ctx, a, id, submit));
  assert.equal(waiting.state, 'waiting');
  await ctx.app.close();
  ctx = await boot(enabled, ctx.dbp, ctx.clock);
  assert.deepEqual(ok(await post(ctx, a, id, submit)), waiting);
  const done = ok(await post(ctx, b, id, submit));
  assert.equal(done.state, 'result');
  assert.equal(done.mine, done.theirs);
  assert.equal(done.expiresAt, first.expiresAt);
  assert.deepEqual(ok(await post(ctx, b, id, submit)), done);
  assert.equal((await db.select().from(schema.friendChallenges)).length, 1);
});

test('expiry purges a completed round without a GET, even after disabling, and skips empty DB on later ticks', async () => {
  const { challengeExpirySweep } = await import('../dist/services/social/friendChallenges.js');
  let calls = 0;
  const provider = { get: async () => { calls++; return db; } };
  const off = challengeExpirySweep(provider, false);
  await off(ctx.clock.now);
  await off(ctx.clock.now);
  assert.equal(calls, 1, 'one drain check after turning off, no ongoing cron');
  await db.insert(schema.contentReleases).values(published(1, words('c')));
  const { roundId, expiresAt } = ok(await post(ctx, a, id, { action: 'invite' }));
  ok(await post(ctx, b, id, { action: 'accept', roundId }));
  for (const u of [b, a]) ok(await post(ctx, u, id, { action: 'submit', roundId, answers: choices }));
  const on = challengeExpirySweep(provider, true);
  const drain = challengeExpirySweep(provider, false);
  const last = new Date(Date.parse(expiresAt) - 1);
  await on(last);
  await drain(last);
  assert.equal((await db.select().from(schema.friendChallenges)).length, 1);
  await drain(new Date(expiresAt));
  assert.deepEqual(await db.select().from(schema.friendChallenges), []);
  const prior = calls;
  await drain(new Date(expiresAt));
  assert.equal(calls, prior);
  const next = ok(await post(ctx, a, id, { action: 'invite' }));
  await Promise.all([on(new Date(next.expiresAt)), on(new Date(next.expiresAt))]);
  assert.deepEqual(await db.select().from(schema.friendChallenges), []);
});

test('hard account deletion removes the challenge and blocks further replay', async () => {
  const person = await member(ctx, 'Huy');
  const friendship = await befriend(ctx, b, person);
  await db.insert(schema.contentReleases).values(published(1, words('c')));
  const { roundId } = ok(await post(ctx, b, friendship, { action: 'invite' }));
  ok(await post(ctx, person, friendship, { action: 'accept', roundId }));
  ok(await post(ctx, b, friendship, { action: 'submit', roundId, answers: choices }));
  const deletion = await ctx.call(person, 'DELETE', '/v1/me', { mode: 'now' });
  assert.equal(deletion.statusCode, 200, deletion.body);
  assert.deepEqual(await db.select().from(schema.friendChallenges), []);
  assert.equal((await post(ctx, b, friendship, { action: 'submit', roundId, answers: choices })).statusCode, 404);
});

test('eligibility loss hides active round; block or unfriend removes its data', async () => {
  await db.insert(schema.contentReleases).values(published(1, words('c')));
  const inv = ok(await post(ctx, b, id, { action: 'invite' }));
  await db.insert(schema.chatRestrictions).values({ userId: a.userId, reason: 'test' });
  assert.deepEqual(ok(await get(ctx, b)), { rounds: [] });
  assert.equal((await post(ctx, b, id, { action: 'decline', roundId: inv.roundId })).statusCode, 404);
  assert.equal((await get(ctx, a)).statusCode, 403);
  await db.delete(schema.chatRestrictions).where(eq(schema.chatRestrictions.userId, a.userId));
  ok(await ctx.call(a, 'PUT', '/v1/chat/blocks/' + b.userId));
  assert.deepEqual(await db.select().from(schema.friendChallenges), []);
  assert.equal((await post(ctx, a, id, { action: 'invite' })).statusCode, 404);
  const second = await befriend(ctx, a, stranger);
  ok(await post(ctx, a, second, { action: 'invite' }));
  ok(await ctx.call(stranger, 'DELETE', '/v1/friends/' + second));
  assert.deepEqual(await db.select().from(schema.friendChallenges), []);
});
