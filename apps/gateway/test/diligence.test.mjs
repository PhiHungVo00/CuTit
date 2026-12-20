import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { eq } from 'drizzle-orm';
import { DILIGENCE_POLICY } from '@vietlearning/contracts/api/diligence';
import { BUNDLED, diligenceDigest, isDiligenceQuestion, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, localizeText } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { purgeDiligence } from '../dist/services/social/diligence.js';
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
const get = async (u, server) => ok(await call(u, 'GET', '/v1/diligence', undefined, server));
const list = async (u, server) => ok(await call(u, 'GET', '/v1/diligence?list=1', undefined, server));
const post = (u, action, payload, server) => call(u, 'POST', '/v1/diligence/' + action, payload, server);
const choose = (u, action, revision = null, friendshipId = id, server) =>
  post(u, 'choice', { action, revision, friendshipId, policy: DILIGENCE_POLICY }, server);
const pair = async (u, friendshipId = id, server) => ok(await post(u, 'pair', { friendshipId }, server));
const begin = async (u, target = 'u1l1', dialect = 'north', server) => {
  const refs = BUNDLED.course.units.flatMap(x => x.lessons).find(l => l.id === target)?.exercises;
  const contentHash = await diligenceDigest(refs ?? [], dialect, BUNDLED);
  return post(u, 'start', { target, dialect, contentHash }, server);
};
const lesson = BUNDLED.course.units.find(u => u.id === 'u1').lessons[0].exercises;
function solve(refs, dialect = 'north') {
  const loc = s => localizeText(s, dialect);
  return refs.filter(isDiligenceQuestion).map(r => {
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
let db, a, b, c, id, app, ctx;
before(async () => {
  app = await makeApp({ ...env, BLOB_DIR: blob }, opts);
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
  await db.delete(schema.diligencePairs);
  await db.delete(schema.diligenceRuns);
});

const startTogether = async () => {
  const { revision } = ok(await choose(a, 'invite'));
  return ok(await choose(b, 'accept', revision));
};
const finish = (u, run, values = answers) => post(u, 'finish', { ...run, answers: values });
const study = async u => {
  const run = ok(await begin(u));
  assert.ok(run);
  assert.deepEqual(ok(await finish(u, run)), { recorded: true });
  return run;
};
const clockAt = ts => { clock.now = new Date(ts); };
const view = async (u, days, selfToday, peerToday) => {
  const actual = await pair(u);
  assert.equal(actual.mode, 'active');
  assert.deepEqual({ ...actual, revision: '' }, { mode: 'active', days, selfToday, peerToday, revision: '' });
};

test('mời, chờ, không tự chấp nhận; chỉ cả hai hoàn tất mới tăng cùng một ngày', async () => {
  assert.deepEqual(await pair(a), { mode: 'empty' });
  const sent = ok(await choose(a, 'invite'));
  assert.deepEqual(sent, { mode: 'outgoing', revision: sent.revision });
  assert.deepEqual(await pair(b), { mode: 'incoming', revision: sent.revision });
  assert.equal(await pair(c), null);
  assert.deepEqual(await get(b), { active: false, incomingIds: [id] });
  assert.equal(ok(await begin(a)), null);
  assert.equal((await choose(a, 'accept', sent.revision)).statusCode, 409);
  assert.equal((await choose(c, 'accept', sent.revision)).statusCode, 404);
  const active = ok(await choose(b, 'accept', sent.revision));
  assert.notEqual(active.revision, sent.revision);
  assert.equal((await choose(b, 'accept', sent.revision)).statusCode, 409);
  await view(a, 0, false, false);
  await study(a); await view(a, 0, true, false); await view(b, 0, false, true);
  const other = await study(b); await view(a, 1, true, true); await view(b, 1, true, true);
  assert.deepEqual(ok(await finish(b, other)), { recorded: true });
  await study(a); await view(a, 1, true, true);
});

test('danh sách chỉ liệt kê cặp của phiên hiện tại; tắt cờ vẫn cho bên đã đồng ý rút', async () => {
  const friendship = await befriend(ctx, a, c);
  const sent = ok(await choose(a, 'invite'));
  const received = ok(await choose(c, 'invite', null, friendship));
  assert.deepEqual(await list(a), { active: false, incomingIds: [friendship], pairIds: [id] });
  assert.deepEqual(await list(b), { active: false, incomingIds: [id], pairIds: [] });
  assert.deepEqual(await list(c), { active: false, incomingIds: [], pairIds: [friendship] });
  assert.deepEqual(await get(a), { active: false, incomingIds: [friendship] });
  assert.equal(await pair(b, friendship), null);
  const active = ok(await choose(b, 'accept', sent.revision));
  assert.deepEqual(await list(b), { active: true, incomingIds: [], pairIds: [id] });
  await db.insert(schema.chatRestrictions).values({ userId: a.userId, reason: 'test' });
  try {
    assert.deepEqual(await list(a), { active: false, incomingIds: [], pairIds: [id] });
    assert.deepEqual(await list(b), { active: false, incomingIds: [], pairIds: [id] });
    assert.deepEqual(await pair(b), { mode: 'closed', revision: active.revision });
  } finally { await db.delete(schema.chatRestrictions).where(eq(schema.chatRestrictions.userId, a.userId)); }
  const off = await makeApp({ ...env, DILIGENCE_ENABLED: 'false' }, opts);
  try {
    assert.deepEqual(await list(a, off), { active: false, incomingIds: [], pairIds: [id] });
    assert.deepEqual(await list(c, off), { active: false, incomingIds: [], pairIds: [friendship] });
    assert.deepEqual(await pair(a, id, off), { mode: 'closed', revision: active.revision });
    assert.equal(ok(await choose(b, 'end', active.revision, id, off)), null);
    assert.deepEqual(await list(a, off), { active: false, incomingIds: [], pairIds: [] });
  } finally { await off.close(); }
  await db.insert(schema.userBlocks).values({ blockerId: c.userId, blockedId: a.userId });
  try {
    assert.deepEqual(await list(c), { active: false, incomingIds: [], pairIds: [] });
    assert.deepEqual(await list(a), { active: false, incomingIds: [], pairIds: [] });
  } finally { await db.delete(schema.userBlocks); }
  ok(await choose(c, 'end', received.revision, friendship));
  await db.delete(schema.friendships).where(eq(schema.friendships.id, friendship));
  assert.deepEqual(await list(c), { active: false, incomingIds: [], pairIds: [] });
});

test('lời mời chỉ hiện lúc đủ điều kiện; quyền rút không tiết lộ lời mời đến đã đóng', async () => {
  const hint = async (u, server) => {
    const r = await call(u, 'GET', '/v1/friends', undefined, server);
    assert.equal(r.statusCode, 200);
    return r.json().diligenceShared;
  };
  const off = await makeApp({ ...env, DILIGENCE_ENABLED: 'false' }, opts);
  const chatOff = await makeApp({ ...env, CHAT_ENABLED: 'false' }, opts);
  const checkHidden = async (sender, receiver, rev, server) => {
    assert.equal(await pair(receiver, id, server), null);
    assert.equal(await hint(receiver, server), undefined);
    assert.deepEqual(await list(receiver, server), { active: false, incomingIds: [], pairIds: [] });
    assert.deepEqual(await pair(sender, id, server), { mode: 'closed', revision: rev });
    assert.equal(await hint(sender, server), true);
    assert.equal(ok(await choose(receiver, 'end', null, id, server)), null);
    assert.equal(ok(await choose(receiver, 'end', rev, id, server)), null);
    assert.equal((await choose(receiver, 'accept', null, id, server)).statusCode, 404);
    assert.equal((await choose(receiver, 'accept', rev, id, server)).statusCode, 404);
    assert.equal(await pair(c, id, server), null);
    assert.equal(await hint(c, server), undefined);
    assert.equal((await choose(c, 'end', rev, id, server)).statusCode, 404);
  };
  try {
    for (const [sender, receiver] of [[a, b], [b, a]]) {
      assert.equal(await hint(sender, app), undefined);
      assert.equal(await hint(receiver, app), undefined);
      const invited = ok(await choose(sender, 'invite'));
      assert.equal(await hint(sender, app), true);
      assert.equal(await hint(receiver, app), undefined);
      assert.deepEqual(await pair(receiver), { mode: 'incoming', revision: invited.revision });
      assert.deepEqual(await get(receiver), { active: false, incomingIds: [id] });
      for (const server of [off, chatOff]) await checkHidden(sender, receiver, invited.revision, server);
      for (const user of [sender, receiver]) {
        await db.insert(schema.chatRestrictions).values({ userId: user.userId, reason: 'test' });
        try { await checkHidden(sender, receiver, invited.revision, app); }
        finally { await db.delete(schema.chatRestrictions).where(eq(schema.chatRestrictions.userId, user.userId)); }
      }
      assert.equal((await pair(sender)).revision, invited.revision); // hidden End never modified the pending invite
      const accepted = ok(await choose(receiver, 'accept', invited.revision));
      assert.notEqual(accepted.revision, invited.revision);
      for (const user of [sender, receiver]) {
        assert.equal(await hint(user, off), true);
        assert.deepEqual(await pair(user, id, off), { mode: 'closed', revision: accepted.revision });
        assert.deepEqual(await list(user, off), { active: false, incomingIds: [], pairIds: [id] });
        assert.equal((await choose(user, 'end', invited.revision, id, off)).statusCode, 409);
      }
      assert.equal(ok(await choose(receiver, 'end', accepted.revision, id, off)), null);
      assert.equal(ok(await choose(receiver, 'end', accepted.revision, id, off)), null);
      assert.deepEqual(ok(await choose(sender, 'end', accepted.revision)), { mode: 'empty' });
      assert.equal(await hint(receiver, off), undefined);
      assert.equal(await hint(sender, off), undefined);
    }
    const ownPending = ok(await choose(a, 'invite'));
    assert.equal(ok(await choose(a, 'end', ownPending.revision, id, off)), null);
    assert.equal(ok(await choose(a, 'end', ownPending.revision, id, off)), null);
    assert.deepEqual(await pair(b), { mode: 'empty' });
    assert.equal(await hint(a, off), undefined);
    assert.equal(await hint(b, off), undefined);
    const blocker = await member(ctx, 'Vu');
    const friend = await member(ctx, 'Diem');
    const friendship = await befriend(ctx, blocker, friend);
    const { revision } = ok(await choose(blocker, 'invite', null, friendship));
    assert.deepEqual(await pair(friend, friendship), { mode: 'incoming', revision });
    assert.equal((await call(friend, 'PUT', '/v1/chat/blocks/' + blocker.userId)).statusCode, 200);
    for (const user of [blocker, friend, c]) {
      assert.equal(await pair(user, friendship), null);
      assert.equal(await pair(user, friendship, off), null);
      assert.equal(await hint(user, off), undefined);
      assert.deepEqual(await list(user, off), { active: false, incomingIds: [], pairIds: [] });
    }
  } finally { await off.close(); await chatOff.close(); }
});

test('qua 17h UTC, khác ngày không gộp; bỏ ngày thực sự thì đứt, không đóng băng', async () => {
  await startTogether();
  await study(a);
  const crossing = ok(await begin(b));
  clockAt('2026-12-13T17:00:00Z');
  assert.deepEqual(ok(await finish(b, crossing)), { recorded: true });
  await view(a, 0, false, true);
  await study(a); await view(a, 1, true, true);
  clockAt('2026-12-14T17:00:00Z');
  await view(a, 1, false, false);
  await Promise.all([study(a), study(b)]);
  await view(a, 2, true, true);
  clockAt('2026-12-16T17:00:00Z'); await view(a, 0, false, false);
  await study(a); await study(b); await view(a, 1, true, true);
});

test('tắt cờ vẫn rút được; quyền và ảnh không lộ khi chờ, từ chối, chặn hoặc xóa tài khoản', async () => {
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(48, 7)]);
  const url = '/v1/diligence/' + id + '/avatar/peer';
  const friendshipUrl = '/v1/friends/' + id + '/avatar';
  const image = (u, path, server) => call(u, 'GET', path, undefined, server);
  assert.equal((await call(b, 'PUT', '/v1/me/avatar', { image: photo.toString('base64') })).statusCode, 204);
  const invited = ok(await choose(a, 'invite'));
  assert.equal((await image(a, url)).statusCode, 404);
  assert.equal((await image(c, friendshipUrl)).statusCode, 404);
  assert.equal(ok(await choose(b, 'end', invited.revision)).mode, 'empty');
  await startTogether();
  await study(a); await study(b);
  assert.deepEqual((await image(a, url)).rawPayload, photo);
  assert.match((await image(a, url)).headers['cache-control'], /no-store/);
  const oldTicket = ok(await begin(a));
  let p = await pair(b);
  for (const flags of [{ CHAT_ENABLED: 'false' }, { DILIGENCE_ENABLED: 'false' }]) {
    const off = await makeApp({ ...env, ...flags }, opts);
    try {
      assert.deepEqual(await get(a, off), { active: false, incomingIds: [] });
      assert.deepEqual(await pair(a, id, off), { mode: 'closed', revision: p.revision });
      assert.equal((await image(a, url, off)).statusCode, 404);
      assert.equal((await begin(a, 'u1l1', 'north', off)).statusCode, 404);
      assert.equal(ok(await choose(b, 'end', p.revision, id, off)), null);
      assert.equal((await db.select().from(schema.diligenceDays)).length, 0);
      p = await startTogether();
    } finally { await off.close(); }
  }
  assert.deepEqual(ok(await finish(a, oldTicket)), { recorded: false });
  await view(a, 0, false, false);
  await db.insert(schema.userBlocks).values({ blockerId: b.userId, blockedId: a.userId });
  assert.equal((await image(a, url)).statusCode, 404);
  assert.equal((await pair(a)).mode, 'closed');
  await db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, b.userId));
  await call(b, 'DELETE', '/v1/me/avatar');
  assert.equal((await image(a, url)).statusCode, 404);
});

test('chuỗi dài qua 90 ngày: giữ số tổng khi dọn dấu từng ngày', async () => {
  await startTogether();
  await db.update(schema.diligencePairs).set({ lastSharedDay: '2026-12-12', sharedDays: 90 });
  clockAt('2026-12-13T16:59:00Z');
  await view(a, 90, false, false);
  await study(a); await study(b);
  await view(a, 91, true, true);
  await study(a); await view(a, 91, true, true);
});

test('12 bài thường × 3 miền được xác minh, không cấp vé bài vượt/nháp/nhập vai/nhập môn', async () => {
  await startTogether();
  const units = BUNDLED.course.units.filter(u => u.reviewed && u.group !== 'intro');
  const actual = units.flatMap(u => u.lessons).filter(l => !l.roleplay);
  assert.equal(actual.length, 12);
  assert.equal(actual.flatMap(l => l.exercises).filter(isDiligenceQuestion).length, 98);
  for (const dialect of ['north', 'central', 'south']) {
    for (const l of actual) {
      const t = ok(await begin(a, l.id, dialect));
      assert.ok(t, l.id + '/' + dialect);
      assert.deepEqual(ok(await finish(a, t, solve(l.exercises, dialect))), { recorded: true });
    }
    clock.now = new Date(+clock.now + 86_400_000);
  }
  for (const target of [...units.map(u => u.id), ...units.flatMap(u => u.lessons).filter(l => l.roleplay).map(l => l.id), 'u0al1', 'unknown'])
    assert.equal(ok(await begin(a, target)), null);
  const introUnits = BUNDLED.course.units.filter(u => u.reviewed && u.group === 'intro');
  assert.ok(introUnits.length > 0);
  for (const unit of introUnits) {
    assert.equal(ok(await begin(a, unit.id)), null, unit.id);
    for (const l of unit.lessons) assert.equal(ok(await begin(a, l.id)), null, l.id);
  }
});

test('thiếu câu, đề cũ, gửi cho người khác không đạt; đúng 0 vẫn là học thật khi đã hoàn tất', async () => {
  await startTogether();
  const corrupt = structuredClone(BUNDLED);
  corrupt.words.find(w => w.id === 'w1').en = 'Previous answer';
  const digest = await diligenceDigest(lesson, 'north', corrupt);
  assert.equal(ok(await post(a, 'start', { target: 'u1l1', dialect: 'north', contentHash: digest })), null);
  const t = ok(await begin(a));
  const known = new Set(answers.filter(x => typeof x === 'string'));
  const wrong = lesson.filter(isDiligenceQuestion).map(r => {
    if (r.type === 'build') {
      const sentence = BUNDLED.sentences.find(x => x.id === r.sentence);
      const order = [...sentence.accepted[0]].reverse();
      assert.ok(!sentence.accepted.some(x => x.join(',') === order.join(',')));
      return order;
    }
    assert.equal(r.type, 'meaning');
    return BUNDLED.words.map(w => r.dir === 'vi-en' ? w.en : localizeText(w.vi, 'north')).find(x => !known.has(x));
  });
  assert.equal((await finish(a, t, wrong.slice(1))).statusCode, 400);
  assert.equal((await finish(a, t, [...wrong, ...answers])).statusCode, 400);
  assert.equal((await finish(b, t, wrong)).statusCode, 404);
  assert.equal((await post(a, 'finish', { ...t, answers: wrong, xp: 900 })).statusCode, 400);
  assert.deepEqual(ok(await finish(a, t, wrong)), { recorded: true });
  await view(a, 0, true, false);
  await study(b); await view(a, 1, true, true);
  const expired = ok(await begin(a));
  clock.now = new Date(+clock.now + 1_800_000);
  assert.equal((await finish(a, expired)).statusCode, 409);
  await purgeDiligence(db, new Date(+clock.now + 92 * 86_400_000));
  assert.equal((await db.select().from(schema.diligenceRuns)).length, 0);
  assert.equal((await db.select().from(schema.diligenceDays)).length, 0);
});

test('khóa đồng thời cả hai người: chỉ 5/6 lời mời khác nhau được chấp nhận', async () => {
  const receivers = [];
  for (let i = 0; i < 6; i++) {
    const sender = await member(ctx, 'Other' + i);
    const id = await befriend(ctx, sender, a);
    receivers.push([id, ok(await choose(sender, 'invite', null, id)).revision]);
  }
  const outcomes = await Promise.all(receivers.map(([id, revision]) => choose(a, 'accept', revision, id)));
  assert.equal(outcomes.filter(r => r.statusCode === 200).length, 5);
  const rejected = outcomes.find(r => r.statusCode === 409);
  assert.equal(rejected?.json().error, 'diligence_pair_limit');
  assert.equal((await db.select().from(schema.diligencePairs)).filter(p => p.acceptedAt).length, 5);
});

test('xóa mềm hoặc hủy bạn xóa hẳn ngày, không thành chuỗi khác khi tham gia lại', async () => {
  const id2 = await befriend(ctx, a, c);
  await startTogether();
  const invitation = ok(await choose(a, 'invite', null, id2));
  ok(await choose(c, 'accept', invitation.revision, id2));
  await study(a); await study(b); await study(c);
  assert.equal((await db.select().from(schema.diligenceDays)).length, 2);
  await scheduleDeletion(db, c.userId, clock.now);
  assert.equal((await db.select().from(schema.diligenceDays)).length, 1);
  assert.equal((await db.select().from(schema.diligenceRuns)).filter(x => x.userId === c.userId).length, 0);
  await call(a, 'DELETE', '/v1/friends/' + id);
  assert.equal(await pair(a), null);
  assert.equal((await db.select().from(schema.diligenceDays)).length, 0);
});
