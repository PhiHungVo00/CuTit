import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { encodeWav, toneVerdict } from '@vietlearning/audio-dsp';
import { DILIGENCE_POLICY } from '@vietlearning/contracts/api/verifiedXp';
import { BUNDLED, PitchReferenceFlyweight, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, localizeText, sentenceText, verifiedXpDigest } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { makeApp, testDbProvider } from './helpers.mjs';
import { member } from './social-helpers.mjs';

const dbp = testDbProvider();
const clock = { now: new Date('2026-12-12T08:00:00Z') };
const env = { JWT_SECRET: randomBytes(32).toString('hex'), CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true',
  AUTH_RATE_LIMIT_PER_MINUTE: '1000', FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '3000' };
const root = mkdtempSync(join(tmpdir(), 'ct-verified-xp-'));
let app, db, other, disabled, noSttApp, fakeTranscript = '', sttCount = 0;
const opts = { db: dbp, clock: () => clock.now, stt: { name: 'synthetic-test-stt', async transcribe() {
  sttCount++;
  return { text: fakeTranscript, confidence: 1 };
} } };
const request = (u, method, url, payload, target = app, headers = {}) => target.inject({ method, url, payload, headers: { ...u.headers, ...headers } });
const post = (u, endpoint, payload, target = app) => request(u, 'POST', '/v1/diligence/xp/' + endpoint, payload, target);
function json(r, status = 200) { assert.equal(r.statusCode, status, r.body); return r.json(); }
const make = name => member({ app, db: () => dbp.get(), clock, call: request }, name);

before(async () => {
  app = await makeApp({ ...env, BLOB_DIR: root }, opts);
  disabled = await makeApp({ ...env, DILIGENCE_ENABLED: 'false', BLOB_DIR: root }, opts);
  noSttApp = await makeApp({ ...env, BLOB_DIR: root }, { ...opts, stt: null, sttConsent4: null });
  db = await dbp.get();
  await seedAndPublish(db, new FsBlobStore(root), { now: clock.now });
  other = await make('Other');
});
after(async () => {
  await Promise.all([app?.close(), disabled?.close(), noSttApp?.close()]);
  await dbp.close();
  rmSync(root, { recursive: true, force: true });
});
const start = async (u, rev, kind, target, dialect, refs) => {
  const contentHash = await verifiedXpDigest(refs, dialect, BUNDLED);
  const result = json(await post(u, 'start', { revision: rev, kind, target, dialect, contentHash }));
  assert.ok(result?.run, target + ' ' + dialect);
  return result;
};
const choose = async u => json(await post(u, 'choice', { share: true, revision: null, policy: DILIGENCE_POLICY })).revision;
function sample(tone) {
  const f0s = PitchReferenceFlyweight.get(tone).contour;
  let phase = 0;
  const pcm = Float32Array.from({length: 16000}, (_,i) => {
    const q = i / 16000 * (f0s.length - 1), at = Math.floor(q);
    phase += 2 * Math.PI * 180 * Math.pow(2, ((f0s[at] ?? 0) + ((f0s[at + 1] ?? f0s[at] ?? 0) - (f0s[at] ?? 0)) * (q - at)) / 12) / 16000;
    return Math.sin(phase) * 0.58;
  });
  return Buffer.from(encodeWav(pcm, 16000));
}
function upload(u, url, audio, fields, target) {
  const boundary = 'verified-xp-test-generated-wav';
  const text = Object.entries(fields).map(([name,value]) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('');
  const body = Buffer.concat([
    Buffer.from(text + `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="synthetic.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
    audio, Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  return request(u, 'POST', url, body, target, { 'content-type': 'multipart/form-data; boundary=' + boundary });
}
const lastRun = async run => (await db.select().from(schema.verifiedXpRuns).where(eq(schema.verifiedXpRuns.id, run)))[0];
async function solve(u, dialect, { run }, refs) {
  const output = [];
  const slots = refs.filter(x => x.type !== 'teach');
  const loc = s => localizeText(s, dialect);
  for (const [slot, r] of slots.entries()) {
    if (r.type === 'speak') {
      const expectedText = loc(sentenceText(BUNDLED.sentences.find(s => s.id === r.sentence)));
      fakeTranscript = expectedText;
      const before = sttCount;
      const a = json(await upload(u, '/v1/speech/assess', sample('ngang'), { expectedText, run, slot }));
      assert.equal(a.mock, false);
      assert.equal(sttCount, before + 1);
      assert.equal((await lastRun(run)).speech[slot], true);
      output.push(null);
    } else if (r.type === 'tone') {
      const before = sttCount;
      assert.deepEqual(json(await upload(u, '/v1/diligence/tone', sample(r.tone), { run, slot })), { recorded: true });
      assert.equal(sttCount, before);
      assert(typeof (await lastRun(run)).speech[slot] === 'boolean');
      output.push(null);
    } else if (r.type === 'meaning' || r.type === 'listen') {
      const w = BUNDLED.words.find(w => w.id === r.word);
      output.push(r.dir === 'vi-en' ? w.en : loc(w.vi));
    } else if (r.type === 'pronoun') output.push(HONORIFIC_PAIRS_20.find(p => p.id === r.pair).speaker);
    else if (r.type === 'dialect') output.push(DIALECT_DICTIONARY.find(x => x.id === r.entry)[r.region]);
    else if (r.type === 'situation') {
      const p = BUNDLED.situations.find(x => x.id === r.situation).a6;
      output.push(p.speaker.split('/')[0].trim() + ' – ' + p.listener.split('/')[0].trim());
    } else if (r.type === 'story') output.push({ story: BUNDLED.stories.find(x => x.id === r.story).questions.map(q => loc(q.answer)) });
    else {
      const s = BUNDLED.sentences.find(x => x.id === r.sentence);
      output.push(r.type === 'build' ? s.accepted[0] : loc(s.tokens[r.blank].text));
    }
  }
  return output;
}
test('12 ordinary and 3 test-outs in each dialect through real Gateway routes, fake STT, PCM fixtures; retry idempotent', async () => {
  const baseline = readdirSync(root, { recursive: true });
  for (const dialect of ['north','central','south']) {
    const u = await make(dialect);
    await db.insert(schema.consents).values({ userId: u.userId, key: 'voice', version: '4', grantedAt: clock.now });
    const rev = await choose(u);
    let lessons = 0, tests = 0;
    for (const unit of BUNDLED.course.units.filter(x => ['u1','u2','u3'].includes(x.id))) {
      for (const lesson of unit.lessons.filter(l => !l.roleplay && l.exercises.length)) {
        const ticket = await start(u, rev, 'lesson', lesson.id, dialect, lesson.exercises);
        const payload = { ...ticket, answers: await solve(u, dialect, ticket, lesson.exercises) };
        const r = json(await post(u, 'finish', payload));
        assert(r.xp >= 10, dialect + ' ' + lesson.id);
        assert.deepEqual(json(await post(u, 'finish', payload)), r);
        assert.deepEqual((await lastRun(ticket.run)).speech, {});
        lessons++;
      }
      const ticket = await start(u, rev, 'test', unit.id, dialect, unit.testOut);
      const payload = { ...ticket, answers: await solve(u, dialect, ticket, unit.testOut) };
      assert.deepEqual(json(await post(u, 'finish', payload)), { xp: 30 });
      tests++;
    }
    assert.equal(lessons,12);
    assert.equal(tests,3);
  }
  assert.deepEqual(readdirSync(root, { recursive: true }), baseline);
});
test('verified lesson XP counts each story question even when the story passes', async () => {
  const dialect = 'north';
  const u = await make('StoryXp');
  await db.insert(schema.consents).values({ userId: u.userId, key: 'voice', version: '4', grantedAt: clock.now });
  const rev = await choose(u);
  const lesson = BUNDLED.course.units.filter(unit => ['u1', 'u2', 'u3'].includes(unit.id))
    .flatMap(unit => unit.lessons).find(l => l.exercises.some(ref => ref.type === 'story'));
  const refs = lesson.exercises.filter(ref => ref.type !== 'teach' && ref.type !== 'trace');
  const run = await start(u, rev, 'lesson', lesson.id, dialect, lesson.exercises);
  const answers = await solve(u, dialect, run, refs);
  const slot = refs.findIndex(ref => ref.type === 'story');
  const story = BUNDLED.stories.find(s => s.id === refs[slot].story);
  answers[slot].story[0] = localizeText(story.questions[0].distractors[0], dialect);
  const total = answers.reduce((n, a) => n + (a?.story?.length ?? 1), 0);
  const tonesWrong = Object.values((await lastRun(run.run)).speech).filter(score => !score).length;
  assert.deepEqual(json(await post(u, 'finish', { ...run, answers })), { xp: 10 + Math.round(10 * (total - 1 - tonesWrong) / total) });
});

test('tone flag OFF absent; no consent, wrong owner, wrong slot, duplicates, post-finish cannot write', async () => {
  const u = await make('Consent');
  const rev = await choose(u);
  const refs = BUNDLED.course.units.find(x => x.id === 'u1').lessons.find(x => x.id === 'u1l2').exercises;
  const { run } = await start(u, rev, 'lesson', 'u1l2', 'north', refs);
  const slot = refs.filter(x => x.type !== 'teach').findIndex(x => x.type === 'tone');
  const tone = () => sample('huyen');
  assert.equal((await upload(u, '/v1/diligence/tone', tone(), { run, slot }, disabled)).statusCode, 404);
  assert.deepEqual(json(await upload(u, '/v1/diligence/tone', tone(), { run, slot })), { recorded: false });
  await db.insert(schema.consents).values({ userId: u.userId, key: 'voice', version: '4', grantedAt: clock.now });
  assert.equal((await upload(u, '/v1/diligence/tone', tone(), { run, slot }, disabled)).statusCode, 404);
  assert.deepEqual(json(await upload(other, '/v1/diligence/tone', tone(), { run, slot })), { recorded: false });
  assert.deepEqual(json(await upload(u, '/v1/diligence/tone', tone(), { run, slot: 0 })), { recorded: false });
  const entries = await Promise.all([1,2].map(() => upload(u, '/v1/diligence/tone', tone(), { run, slot })));
  assert.deepEqual(entries.map(r => json(r).recorded).sort(), [false,true]);
  await db.delete(schema.consents).where(eq(schema.consents.userId, u.userId));
  assert.deepEqual(json(await upload(u, '/v1/diligence/tone', tone(), { run, slot })), { recorded: false });
  await db.insert(schema.consents).values({ userId: u.userId, key: 'voice', version: '4', grantedAt: clock.now });
  const refsOnly = refs.filter(x => x.type !== 'teach');
  const spokenSlot = refsOnly.findIndex(x => x.type === 'speak');
  const speech = refsOnly[spokenSlot];
  const expectedText = sentenceText(BUNDLED.sentences.find(x => x.id === speech.sentence));
  fakeTranscript = 'đây là câu khác';
  assert.equal(json(await upload(u, '/v1/speech/assess', tone(), { expectedText: fakeTranscript, run, slot: spokenSlot })).mock, false);
  assert.equal(Object.hasOwn((await lastRun(run)).speech, spokenSlot), false);
  const unavailable = json(await upload(u, '/v1/speech/assess', tone(), { expectedText, run, slot: spokenSlot }, noSttApp), 503);
  assert.equal(unavailable.error, 'llm_busy');
  for (const field of ['mock', 'score', 'transcript', 'words']) assert.ok(!(field in unavailable), field);
  assert.equal(Object.hasOwn((await lastRun(run)).speech, spokenSlot), false);
  const answers = refsOnly.map((_, i) => i === spokenSlot ? 'forged' : null);
  json(await post(u, 'finish', { run, answers }), 400);
  answers[spokenSlot] = null;
  json(await post(u, 'finish', { run, answers }));
  assert.deepEqual((await lastRun(run)).speech, {});
  assert.deepEqual(json(await upload(u, '/v1/diligence/tone', tone(), { run, slot })), { recorded: false });
});

test('new verified tone and speak evidence require exact voice v4; previous valid evidence and idempotent results survive withdrawal', async () => {
  const u = await make('VoiceConsentV4');
  const rev = await choose(u);
  const refs = BUNDLED.course.units.find(x => x.id === 'u1').lessons.find(x => x.id === 'u1l2').exercises;
  const ranked = refs.filter(x => x.type !== 'teach' && x.type !== 'trace');
  const toneSlot = ranked.findIndex(x => x.type === 'tone');
  const spokenSlot = ranked.findIndex(x => x.type === 'speak');
  assert.ok(toneSlot >= 0 && spokenSlot >= 0);
  const expectedText = sentenceText(BUNDLED.sentences.find(x => x.id === ranked[spokenSlot].sentence));
  const first = await start(u, rev, 'lesson', 'u1l2', 'north', refs);
  const recordTone = async run => json(await upload(u, '/v1/diligence/tone', sample(ranked[toneSlot].tone), { run, slot: toneSlot }));
  const assess = async run => {
    fakeTranscript = expectedText;
    const assessed = json(await upload(u, '/v1/speech/assess', sample('ngang'), { expectedText, run, slot: spokenSlot, voiceConsent: '4' }));
    assert.equal(assessed.mock, false, 'ordinary assessment still uses isolated real route/fixture');
  };
  for (const version of [null, '3', '5']) {
    if (version) await db.insert(schema.consents).values({ userId: u.userId, key: 'voice', version, grantedAt: clock.now });
    assert.deepEqual(await recordTone(first.run), { recorded: false });
    await assess(first.run);
    assert.deepEqual((await lastRun(first.run)).speech, {}, 'stale/unknown or absent consent must not mark proof');
  }
  await db.insert(schema.consents).values({ userId: u.userId, key: 'voice', version: '4', grantedAt: clock.now });
  assert.deepEqual(await recordTone(first.run), { recorded: true });
  await assess(first.run);
  const valid = (await lastRun(first.run)).speech;
  assert.equal(typeof valid[toneSlot], 'boolean');
  assert.equal(typeof valid[spokenSlot], 'boolean');
  // Retain previous evidence correctly captured while v4 was active.
  await db.delete(schema.consents).where(and(eq(schema.consents.userId, u.userId), eq(schema.consents.key,'voice'), eq(schema.consents.version,'4')));
  assert.deepEqual((await lastRun(first.run)).speech, valid);
  const second = await start(u, rev, 'lesson', 'u1l2', 'north', refs);
  assert.deepEqual(await recordTone(second.run), { recorded: false });
  await assess(second.run);
  assert.deepEqual((await lastRun(second.run)).speech, {});
  const answered = { run: first.run, answers: ranked.map(() => null) };
  const previous = json(await post(u,'finish',answered));
  assert.ok(previous.xp > 0);
  assert.deepEqual(json(await post(u,'finish',answered)),previous);
  const unproved = json(await post(u,'finish',{ run:second.run,answers:ranked.map(()=>null) }));
  assert.deepEqual(unproved,{xp:0});
});
