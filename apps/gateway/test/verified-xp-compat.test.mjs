import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { eq } from 'drizzle-orm';
import { DILIGENCE_POLICY } from '@vietlearning/contracts/api/verifiedXp';
import { BUNDLED, verifiedXpDigest, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, localizeText } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { purgeVerifiedXp } from '../dist/services/social/verifiedXp.js';
import { scheduleDeletion } from '../dist/services/auth/lifecycle.js';
import { makeApp, testDbProvider } from './helpers.mjs';
import { member, befriend } from './social-helpers.mjs';

const JWT_SECRET = randomBytes(32).toString('hex');
const env = { JWT_SECRET, CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true',
  AUTH_RATE_LIMIT_PER_MINUTE: '1000', FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '3000' };
const clock = { now: new Date('2026-12-12T08:00:00Z') };
const dbp = testDbProvider();
const opts = { db: dbp, clock: () => new Date(clock.now) };
const blob = mkdtempSync(join(tmpdir(), 'ct-diligence-'));
const call = (u, method, url, payload, server = app) => server.inject({ method, url, payload, headers: u.headers });
const ok = (r) => {
  assert.equal(r.statusCode, 200, r.body);
  assert.match(r.headers['cache-control'], /no-store/);
  return r.json();
};
const get = async (u, server) => ok(await call(u, 'GET', '/v1/diligence/xp', undefined, server));
const post = (u, action, payload, server) => call(u, 'POST', '/v1/diligence/xp/' + action, payload, server);
const choose = (u, share = true, revision = null, server) => post(u, 'choice', { share, revision, policy: DILIGENCE_POLICY }, server);
const pair = async (u, friendshipId = id) => ok(await post(u, 'compare', { friendshipId }));
const begin = async (u, revision, target = 'u1l1', kind = 'lesson', dialect = 'north') => {
  const refs = kind === 'test' ? BUNDLED.course.units.find(x => x.id === target)?.testOut
    : BUNDLED.course.units.flatMap(x => x.lessons).find(l => l.id === target)?.exercises;
  const contentHash = await verifiedXpDigest(refs ?? [], dialect, BUNDLED);
  return post(u, 'start', { revision, kind, target, dialect, contentHash });
};
const lesson = BUNDLED.course.units.find(u => u.id === 'u1').lessons[0].exercises;
function solve(refs, dialect = 'north') {
  const loc = s => localizeText(s, dialect);
  return refs.map(r => {
    if (r.type === 'meaning') {
      const word = BUNDLED.words.find(w => w.id === r.word);
      return r.dir === 'vi-en' ? word.en : loc(word.vi);
    }
    if (r.type === 'dialect') return DIALECT_DICTIONARY.find(e => e.id === r.entry)[r.region];
    if (r.type === 'pronoun') return HONORIFIC_PAIRS_20.find(p => p.id === r.pair).speaker;
    const s = BUNDLED.sentences.find(s => s.id === r.sentence);
    return r.type === 'build' ? s.accepted[0] : loc(s.tokens[r.blank].text);
  });
}
const answers = solve(lesson);
const zero = { xp: 0, days: 0 };
let db, a, b, c, id, app, ctx;
before(async () => {
  app = await makeApp(env, opts);
  db = await dbp.get();
  await seedAndPublish(db, new FsBlobStore(blob), { now: clock.now });
  ctx = { app, db: () => dbp.get(), clock, call };
  a = await member(ctx, 'Lan');
  b = await member(ctx, 'Mai');
  c = await member(ctx, 'Hong');
  id = await befriend(ctx, a, b);
});
after(async () => {
  await app?.close();
  await dbp.close();
  rmSync(blob, { recursive: true, force: true });
});
beforeEach(async () => {
  clock.now = new Date('2026-12-13T16:59:00Z');
  await db.delete(schema.verifiedXpChoices);
});

test('XP OFF chỉ cho xem lựa chọn của mình và rút quyền cũ, không mở lại hay tính điểm', async () => {
  for (const config of [{ CHAT_ENABLED: 'true' }, { DILIGENCE_ENABLED: 'true', CHAT_ENABLED: 'false' }]) {
    const { revision } = ok(await choose(a, true, (await get(a)).revision));
    ok(await begin(a, revision));
    const off = await makeApp({ JWT_SECRET, ...config }, opts);
    const friends = async (user) => {
      const reply = await call(user, 'GET', '/v1/friends?today=2026-12-13', undefined, off);
      assert.equal(reply.statusCode, 200, reply.body);
      return reply.json();
    };
    try {
      assert.equal(await get(b, off), null);
      assert.equal((await friends(b)).verifiedXpShared, undefined);
      assert.deepEqual(await get(a, off), { mode: 'withdraw', revision });
      assert.equal((await friends(a)).verifiedXpShared, true);
      assert.equal((await choose(b, true, null, off)).statusCode, 404);
      assert.equal((await choose(a, true, revision, off)).statusCode, 404);
      assert.equal((await choose(b, false, revision, off)).statusCode, 409);
      for (const route of ['compare', 'start', 'finish']) assert.equal((await post(a, route, {}, off)).statusCode, 404);
      assert.equal((await call(a, 'POST', '/v1/diligence/tone', {}, off)).statusCode, 404);
      assert.equal(ok(await choose(a, false, revision, off)), null);
      assert.equal(await get(a, off), null);
      assert.equal((await friends(a)).verifiedXpShared, undefined);
      assert.equal((await db.select().from(schema.verifiedXpRuns)).length, 0);
      assert.equal((await get(a)).mode, 'off');
    } finally { await off.close(); }
  }
});

test('Khách và thiếu handle vẫn bị chặn; không chặn theo tuổi đã khai hoặc chưa khai (#272)', async () => {
  for (const flags of [{ guest: true }, { handle: null }]) {
    const user = await member(ctx, 'Other', flags);
    assert.equal(await get(user), null);
    assert.equal((await choose(user)).statusCode, 404);
  }
  for (const flags of [{ isAdult: false }, {}]) {
    const user = await member(ctx, 'Member', flags);
    assert.equal((await get(user)).mode, 'off');
    assert.equal(ok(await choose(user)).mode, 'on');
  }
  ok(await choose(c));
  assert.equal(await pair(c), null);
});

test('không cấp vé khi bộ câu hỏi, từ điển hoặc thứ tự khác máy chủ', async () => {
  const { revision } = ok(await choose(a));
  const body = { kind: 'lesson', target: 'u1l1', revision, dialect: 'north' };
  const old = structuredClone(BUNDLED);
  old.words.find(w => w.id === 'w1').en = 'Different previous answer';
  assert.equal((await post(a, 'start', body)).statusCode, 400);
  for (const contentHash of [
    await verifiedXpDigest(lesson, 'north', old),
    await verifiedXpDigest([...lesson].reverse(), 'north', BUNDLED),
    await verifiedXpDigest(lesson, 'central', BUNDLED)
  ]) assert.equal(ok(await post(a, 'start', { ...body, contentHash })), null);
  assert.equal((await db.select().from(schema.verifiedXpRuns)).length, 0);
  assert.ok(ok(await begin(a, revision)));
});

test('bài thật, bật hai phía; không hồi tố, tính một lần, tính tuần và ngày theo UTC+7', async () => {
  const { revision } = ok(await choose(a));
  const early = ok(await begin(a, revision));
  assert.ok(early?.run);
  assert.deepEqual(ok(await post(a, 'finish', { ...early, answers })), { xp: 25 });
  assert.equal(await pair(a), null);
  clock.now = new Date(+clock.now + 10_000);
  ok(await choose(b));
  assert.deepEqual(await pair(a), { self: zero, peer: zero });
  const ticket = ok(await begin(a, revision));
  assert.equal((await post(a, 'finish', { ...ticket, answers, xp: 900 })).statusCode, 400);
  assert.equal((await post(a, 'finish', { ...ticket, answers: answers.slice(1) })).statusCode, 400);
  assert.equal((await post(b, 'finish', { ...ticket, answers })).statusCode, 404);
  const finish = () => post(a, 'finish', { ...ticket, answers });
  assert.deepEqual((await Promise.all([finish(), finish()])).map(ok), [{ xp: 25 }, { xp: 25 }]);
  assert.deepEqual(await pair(b), { peer: { xp: 25, days: 1 }, self: zero });
  clock.now = new Date('2026-12-13T17:00:00Z');
  assert.deepEqual(await pair(a), { self: { xp: 0, days: 1 }, peer: zero });
  const fresh = ok(await begin(a, revision));
  ok(await post(a, 'finish', { ...fresh, answers }));
  assert.deepEqual(await pair(b), { self: zero, peer: { xp: 25, days: 2 } });
  clock.now = new Date('2026-12-16T17:00:00Z');
  assert.deepEqual(await pair(a), { self: { xp: 25, days: 0 }, peer: zero });
});

test('3 bài vượt × 3 miền, nhận bài giọng nói nhưng không nhận bài nhập môn, bản nháp hoặc bài không tồn tại', async () => {
  const { revision } = ok(await choose(a));
  const units = BUNDLED.course.units.filter(u => u.reviewed && u.group !== 'intro');
  assert.equal(units.length, 3);
  for (const unit of units) {
    for (const dialect of ['north', 'central', 'south']) {
      const ticket = ok(await begin(a, revision, unit.id, 'test', dialect));
      assert.ok(ticket, unit.id + '/' + dialect);
      assert.deepEqual(ok(await post(a, 'finish', { ...ticket, answers: solve(unit.testOut, dialect) })), { xp: 30 });
    }
    for (const l of unit.lessons.filter(l => l.roleplay)) assert.equal(ok(await begin(a, revision, l.id)), null);
  }
  for (const target of ['u0al1', 'does-not-exist']) assert.equal(ok(await begin(a, revision, target)), null);
  const introUnits = BUNDLED.course.units.filter(u => u.reviewed && u.group === 'intro');
  assert.ok(introUnits.length > 0);
  for (const unit of introUnits) {
    assert.equal(ok(await begin(a, revision, unit.id, 'test')), null, unit.id);
    for (const l of unit.lessons) assert.equal(ok(await begin(a, revision, l.id)), null, l.id);
  }
});

test('quyền thay đổi, chặn, bỏ bạn, bật lại: lệnh và phiên cũ không dùng được', async () => {
  const { revision } = ok(await choose(a));
  ok(await choose(b));
  const ticket = ok(await begin(a, revision));
  ok(await choose(a, false, revision));
  assert.equal(await pair(b), null);
  assert.equal((await choose(a)).statusCode, 409);
  const updated = ok(await choose(a, true, (await get(a)).revision));
  assert.equal((await post(a, 'finish', { ...ticket, answers })).statusCode, 404);
  assert.equal((await choose(a, false, revision)).statusCode, 409);
  assert.equal((await db.select().from(schema.verifiedXpRuns)).length, 0);
  await db.insert(schema.userBlocks).values({ blockerId: b.userId, blockedId: a.userId });
  assert.equal(await pair(a), null);
  assert.equal(await pair(b), null);
  await db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, b.userId));
  const expired = ok(await begin(a, updated.revision));
  const opened = clock.now;
  // Bài dở: lượt chưa nộp còn sau vài giờ (vào lại làm tiếp), chỉ bị dọn sau 30 ngày như phiên dở trên máy.
  clock.now = new Date(+opened + 6 * 3_600_000);
  await purgeVerifiedXp(db, clock.now);
  assert.equal((await db.select().from(schema.verifiedXpRuns)).length, 1);
  clock.now = new Date(+opened + 30 * 86_400_000);
  assert.equal((await post(a, 'finish', { ...expired, answers })).statusCode, 409);
  await purgeVerifiedXp(db, clock.now);
  assert.equal((await db.select().from(schema.verifiedXpRuns)).length, 0);
  clock.now = opened;
  await db.delete(schema.friendships).where(eq(schema.friendships.id, id));
  assert.equal(await pair(a), null);
  id = await befriend(ctx, a, b);
});

test('làm dở rồi quay lại sau nhiều giờ: nộp cùng lượt vẫn tính XP', async () => {
  const { revision } = ok(await choose(a));
  const ticket = ok(await begin(a, revision));
  clock.now = new Date(+clock.now + 5 * 3_600_000);
  assert.deepEqual(ok(await post(a, 'finish', { ...ticket, answers })), { xp: 25 });
});

test('hẹn xóa tài khoản xóa ngay sự đồng ý và mọi chứng nhận', async () => {
  const { revision } = ok(await choose(c));
  ok(await begin(c, revision));
  await scheduleDeletion(db, c.userId, clock.now);
  assert.equal((await db.select().from(schema.verifiedXpChoices)).length, 0);
  assert.equal((await db.select().from(schema.verifiedXpRuns)).length, 0);
});
