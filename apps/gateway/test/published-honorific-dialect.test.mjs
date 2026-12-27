import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import {
  BUNDLED,
  DIALECT_DICTIONARY,
  HONORIFIC_PAIRS_20,
  diligenceDigest,
  findSituation,
  isDiligenceQuestion,
  localizeText,
  setContentSource,
  verifiedXpDigest,
  withPublished,
} from '@vietlearning/content';
import { DILIGENCE_POLICY as STREAK_POLICY } from '@vietlearning/contracts/api/diligence';
import { DILIGENCE_POLICY as XP_POLICY } from '@vietlearning/contracts/api/verifiedXp';
import { schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { previewRelease, publish, rollback } from '../dist/services/content/publish.js';
import { gradingPlan as diligencePlan } from '../dist/services/social/diligenceScore.js';
import { gradingPlan as xpPlan } from '../dist/services/social/verifiedXpQuestions.js';
import { makeApp, testDbProvider } from './helpers.mjs';
import { befriend, member } from './social-helpers.mjs';

const { contentEntries, contentReleases } = schema;
const JWT_SECRET = randomBytes(32).toString('hex');
const env = {
  JWT_SECRET,
  CHAT_ENABLED: 'true',
  DILIGENCE_ENABLED: 'true',
  AUTH_RATE_LIMIT_PER_MINUTE: '1000',
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '1000',
  RATE_LIMIT_PER_MINUTE: '3000',
};
const clock = { now: new Date('2026-12-26T08:00:00Z') };
const dbp = testDbProvider();
const blobDir = mkdtempSync(join(tmpdir(), 'ct-hon-dia-'));
const blob = new FsBlobStore(blobDir);
const firstTerm = (s) => s.split('/')[0].trim();
const pairLabel = (p) => `${firstTerm(p.speaker)} – ${firstTerm(p.listener)}`;

let app, db, ctx, a, b, friendshipId;
const call = (u, method, url, payload) => app.inject({ method, url, payload, headers: u.headers });
const ok = (r) => {
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
};

const h10Base = HONORIFIC_PAIRS_20.find((p) => p.id === 'h10');
const h14Base = HONORIFIC_PAIRS_20.find((p) => p.id === 'h14');
const d3Base = DIALECT_DICTIONARY.find((e) => e.id === 'd3');
const u1l2 = BUNDLED.course.units.find((u) => u.id === 'u1').lessons.find((l) => l.id === 'u1l2').exercises;
const u2l4 = BUNDLED.course.units.find((u) => u.id === 'u2').lessons.find((l) => l.id === 'u2l4').exercises;

function solveDiligence(refs, dialect, data) {
  const honorificPairs = withPublished(HONORIFIC_PAIRS_20, data.honorificPairs, data.deprecatedLearnerIds?.honorificPairs);
  const dialectEntries = withPublished(DIALECT_DICTIONARY, data.dialectEntries, data.deprecatedLearnerIds?.dialectEntries);
  const loc = (text) => localizeText(text, dialect, dialectEntries);
  return refs.filter(isDiligenceQuestion).map((r) => {
    if (r.type === 'meaning') {
      const word = data.words.find((w) => w.id === r.word);
      return r.dir === 'vi-en' ? word.en : loc(word.vi);
    }
    if (r.type === 'pronoun') return honorificPairs.find((p) => p.id === r.pair).speaker;
    if (r.type === 'dialect') return dialectEntries.find((e) => e.id === r.entry)[r.region];
    const s = data.sentences.find((item) => item.id === r.sentence);
    return r.type === 'build' ? s.accepted[0] : loc(s.tokens[r.blank].text);
  });
}

function solveXp(refs, dialect, data, overridePronoun) {
  const honorificPairs = withPublished(HONORIFIC_PAIRS_20, data.honorificPairs, data.deprecatedLearnerIds?.honorificPairs);
  const dialectEntries = withPublished(DIALECT_DICTIONARY, data.dialectEntries, data.deprecatedLearnerIds?.dialectEntries);
  const loc = (text) => localizeText(text, dialect, dialectEntries);
  return refs.filter((r) => r.type !== 'teach').map((r) => {
    if (r.type === 'meaning' || r.type === 'listen') {
      const word = data.words.find((w) => w.id === r.word);
      return r.type === 'meaning' && r.dir === 'vi-en' ? word.en : loc(word.vi);
    }
    if (r.type === 'fill') {
      const s = data.sentences.find((item) => item.id === r.sentence);
      return loc(s.tokens[r.blank].text);
    }
    if (r.type === 'build') {
      return data.sentences.find((item) => item.id === r.sentence).accepted[0];
    }
    if (r.type === 'pronoun') {
      if (r.pair === 'h10' && overridePronoun) return overridePronoun;
      return honorificPairs.find((p) => p.id === r.pair).speaker;
    }
    if (r.type === 'dialect') return dialectEntries.find((e) => e.id === r.entry)[r.region];
    if (r.type === 'situation') return pairLabel(data.situations.find((x) => x.id === r.situation).a6);
    if (r.type === 'story') {
      return { story: data.stories.find((x) => x.id === r.story).questions.map((q) => loc(q.answer)) };
    }
    return null;
  });
}

before(async () => {
  app = await makeApp({ ...env, BLOB_DIR: blobDir }, { db: dbp, clock: () => new Date(clock.now) });
  db = await dbp.get();
  await seedAndPublish(db, blob, { now: clock.now });
  ctx = { app, db: () => dbp.get(), clock, call };
  a = await member(ctx, 'An');
  b = await member(ctx, 'Binh');
  friendshipId = await befriend(ctx, a, b);
  const { revision } = ok(await call(a, 'POST', '/v1/diligence/choice', { action: 'invite', revision: null, friendshipId, policy: STREAK_POLICY }));
  ok(await call(b, 'POST', '/v1/diligence/choice', { action: 'accept', revision, friendshipId, policy: STREAK_POLICY }));
});

after(async () => {
  setContentSource(BUNDLED);
  await app?.close();
  await dbp.close();
  rmSync(blobDir, { recursive: true, force: true });
});

test('phát hành cập nhật a6 tình huống, chấm xưng hô/phương ngữ theo bản phát hành và không loại người học dùng gói cũ', async () => {
  const v1 = structuredClone(BUNDLED);
  const v1HashPronoun = await diligenceDigest(u1l2, 'north', v1);
  const v1HashDialect = await diligenceDigest(u2l4, 'south', v1);

  const xpOnA = ok(await call(a, 'POST', '/v1/diligence/xp/choice', { share: true, revision: null, policy: XP_POLICY }));
  const xpOnB = ok(await call(b, 'POST', '/v1/diligence/xp/choice', { share: true, revision: null, policy: XP_POLICY }));
  const v1XpHash = await verifiedXpDigest(u1l2, 'north', v1);

  // Mở sẵn 1 lượt streak và 1 lượt XP trên bản 1 trước khi chủ app phát hành bản 2
  const inflightStreak = ok(await call(a, 'POST', '/v1/diligence/start', { target: 'u1l2', dialect: 'north', contentHash: v1HashPronoun }));
  assert.ok(inflightStreak);
  const inflightXp = ok(await call(a, 'POST', '/v1/diligence/xp/start', {
    revision: xpOnA.revision, kind: 'lesson', target: 'u1l2', dialect: 'north', contentHash: v1XpHash,
  }));
  assert.ok(inflightXp);

  // Sửa h10 (speaker + explanationEn), thêm hp-1, sửa d3 (south: 'khóm')
  const h10Next = { ...h10Base, speaker: 'mình', explanationEn: 'Updated EN explanation from v2.', reviewed: true };
  const hp1 = { ...h14Base, id: 'hp-1', speaker: 'ta', listener: 'ngươi', reviewed: true };
  const d3Next = { ...d3Base, south: 'khóm', reviewed: true };
  await db.insert(contentEntries).values([
    { id: 'h10', kind: 'honorific_pair', rev: 1, status: 'approved', origin: 'manual', doc: h10Next, editedAt: clock.now, reviewedAt: clock.now },
    { id: 'hp-1', kind: 'honorific_pair', rev: 1, status: 'approved', origin: 'manual', doc: hp1, editedAt: clock.now, reviewedAt: clock.now },
    { id: 'd3', kind: 'dialect_entry', rev: 1, status: 'approved', origin: 'manual', doc: d3Next, editedAt: clock.now, reviewedAt: clock.now },
  ]);

  const preview = await previewRelease(db, { blob });
  assert.ok(preview.changedUnits.some((u) => u.id === 'u1'));
  assert.equal(preview.sharedChanged, true);

  clock.now = new Date('2026-12-26T08:05:00Z');
  const v2Out = await publish(db, blob, { actorUserId: null, now: clock.now });
  assert.ok(v2Out.ok);
  assert.equal(v2Out.version, 2);
  assert.equal(findSituation('hs1')?.a6.explanationEn, 'Updated EN explanation from v2.');

  // Bản 1 đã mở trước khi phát hành bản 2 vẫn nộp hợp lệ (không bị 409)
  assert.deepEqual(
    ok(await call(a, 'POST', '/v1/diligence/finish', { run: inflightStreak.run, answers: solveDiligence(u1l2, 'north', v1) })),
    { recorded: true },
  );
  const inflightXpResult = ok(await call(a, 'POST', '/v1/diligence/xp/finish', {
    run: inflightXp.run, answers: solveXp(u1l2, 'north', v1),
  }));
  assert.ok(inflightXpResult.xp > 0);

  // Người học VẪN ĐANG DÙNG gói cũ v1 mở và nộp bài sau khi v2 đã phát hành
  const oldClientRun = ok(await call(b, 'POST', '/v1/diligence/start', { target: 'u1l2', dialect: 'north', contentHash: v1HashPronoun }));
  assert.ok(oldClientRun);
  assert.deepEqual(
    ok(await call(b, 'POST', '/v1/diligence/finish', { run: oldClientRun.run, answers: solveDiligence(u1l2, 'north', v1) })),
    { recorded: true },
  );
  const oldClientDialect = ok(await call(b, 'POST', '/v1/diligence/start', { target: 'u2l4', dialect: 'south', contentHash: v1HashDialect }));
  assert.ok(oldClientDialect);
  assert.deepEqual(
    ok(await call(b, 'POST', '/v1/diligence/finish', { run: oldClientDialect.run, answers: solveDiligence(u2l4, 'south', v1) })),
    { recorded: true },
  );
  const oldClientXp = ok(await call(b, 'POST', '/v1/diligence/xp/start', {
    revision: xpOnB.revision, kind: 'lesson', target: 'u1l2', dialect: 'north', contentHash: v1XpHash,
  }));
  assert.ok(oldClientXp);
  assert.ok(ok(await call(b, 'POST', '/v1/diligence/xp/finish', { run: oldClientXp.run, answers: solveXp(u1l2, 'north', v1) })).xp > 0);

  // Người học dùng gói mới v2 khớp dữ liệu đã phát hành (cả câu trả lời mới và nhiễu từ cặp mới thêm hp-1)
  const [r2] = await db.select().from(contentReleases).where(eq(contentReleases.version, 2));
  const v2 = r2.snapshot;
  const v2HashPronoun = await diligenceDigest(u1l2, 'north', v2);
  const v2HashDialect = await diligenceDigest(u2l4, 'south', v2);
  const v2XpHash = await verifiedXpDigest(u1l2, 'north', v2);
  assert.notEqual(v2HashPronoun, v1HashPronoun);
  assert.notEqual(v2HashDialect, v1HashDialect);

  const newStreak = ok(await call(a, 'POST', '/v1/diligence/start', { target: 'u1l2', dialect: 'north', contentHash: v2HashPronoun }));
  assert.ok(newStreak);
  assert.deepEqual(
    ok(await call(a, 'POST', '/v1/diligence/finish', { run: newStreak.run, answers: solveDiligence(u1l2, 'north', v2) })),
    { recorded: true },
  );
  const newDialect = ok(await call(a, 'POST', '/v1/diligence/start', { target: 'u2l4', dialect: 'south', contentHash: v2HashDialect }));
  assert.ok(newDialect);
  assert.deepEqual(
    ok(await call(a, 'POST', '/v1/diligence/finish', { run: newDialect.run, answers: solveDiligence(u2l4, 'south', v2) })),
    { recorded: true },
  );
  const newXp = ok(await call(a, 'POST', '/v1/diligence/xp/start', {
    revision: xpOnA.revision, kind: 'lesson', target: 'u1l2', dialect: 'north', contentHash: v2XpHash,
  }));
  assert.ok(newXp);
  // Chọn 'ta' (từ hp-1 mới thêm) phải được chấp nhận là đáp án hợp lệ (sai), không trả 400
  const pickedNewDistractor = ok(await call(a, 'POST', '/v1/diligence/xp/finish', {
    run: newXp.run, answers: solveXp(u1l2, 'north', v2, 'ta'),
  }));
  assert.ok(pickedNewDistractor.xp > 0);
  const planV2 = await xpPlan(db, 'lesson', 'u1l2', 'north', clock.now, 2);
  const h10Slot = u1l2.findIndex((r) => r.type === 'pronoun' && r.pair === 'h10');
  assert.equal(planV2.questions[h10Slot].grade('mình'), true);
  assert.equal(planV2.questions[h10Slot].grade('ta'), false);

  // Ngừng dùng h10 ở v3 ⇒ bài còn trỏ h10 vẫn chấm được bằng bản đóng gói, không mất chuỗi/XP
  await db.update(contentEntries).set({ deprecated: true }).where(eq(contentEntries.id, 'h10'));
  clock.now = new Date('2026-12-26T08:10:00Z');
  const v3Out = await publish(db, blob, { actorUserId: null, now: clock.now });
  assert.ok(v3Out.ok);
  assert.ok(await diligencePlan(db, 'u1l2', 'north', clock.now, 3));
  assert.ok(await xpPlan(db, 'lesson', 'u1l2', 'north', clock.now, 3));

  // Quay lại bản 1 khôi phục nguyên bản chụp a6 cũ
  clock.now = new Date('2026-12-26T08:15:00Z');
  const rb = await rollback(db, blob, 1, { actorUserId: null, now: clock.now });
  assert.equal(rb.ok, true);
  assert.equal(findSituation('hs1')?.a6.explanationEn, BUNDLED.situations.find((s) => s.id === 'hs1').a6.explanationEn);
});
