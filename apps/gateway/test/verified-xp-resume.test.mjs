import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { DILIGENCE_POLICY } from '@vietlearning/contracts/api/verifiedXp';
import { BUNDLED, verifiedXpDigest, PitchReferenceFlyweight } from '@vietlearning/content';
import { encodeWav } from '@vietlearning/audio-dsp';
import { schema } from '../dist/db/client.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { makeApp, testDbProvider } from './helpers.mjs';
import { member } from './social-helpers.mjs';

test('verified resume is owner/grant/immutable-plan bound, read-only, retains actual tone proof, rejects expired/completed', async t => {
  const dbp = testDbProvider();
  const root = await mkdtemp(join(tmpdir(), 'cutit-verified-resume-'));
  const clock = { now: new Date('2026-12-12T08:00:00Z') };
  let app, disabled;
  t.after(async () => {
    try { await Promise.all([app?.close(), disabled?.close()]); }
    finally { await dbp.close(); await rm(root, { recursive: true, force: true }); }
  });
  const env = { JWT_SECRET: randomBytes(32).toString('hex'), CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true',
    AUTH_RATE_LIMIT_PER_MINUTE: '1000', FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '1000', RATE_LIMIT_PER_MINUTE: '3000',
    BLOB_DIR: root, TTS_PROVIDER: 'none', CONTENT_TTS_PROVIDER: 'none', MAIL_PROVIDER: 'none', PUSH_PROVIDER: 'none' };
  const opts = { db: dbp, clock: () => clock.now, llm: null, vision: null, stt: null, sttConsent4: null, tts: null, identity: null };
  app = await makeApp(env, opts);
  disabled = await makeApp({ ...env, DILIGENCE_ENABLED: 'false' }, opts);
  const db = await dbp.get();
  await seedAndPublish(db, new FsBlobStore(root), { now: clock.now });
  const call = (u, method, url, payload, target = app, headers = {}) => target.inject({ method, url, payload, headers: { ...u?.headers, ...headers } });
  const post = (u, endpoint, body, target) => call(u, 'POST', '/v1/diligence/xp/' + endpoint, body, target);
  const json = (r, status = 200) => { assert.equal(r.statusCode, status, r.body); return r.json(); };
  const mk = name => member({ app, db: () => dbp.get(), clock, call }, name);
  const a = await mk('ResumeA'), b = await mk('ResumeB');
  const choice = async (u, share, revision) => json(await post(u, 'choice', { share, revision, policy: DILIGENCE_POLICY })).revision;
  const rev = await choice(a, true, null), revB = await choice(b, true, null);
  const lesson = BUNDLED.course.units.filter(u => ['u1','u2','u3'].includes(u.id))
    .flatMap(u => u.lessons).find(l => !l.roleplay && l.exercises.some(r => r.type === 'tone'));
  assert.ok(lesson);
  const hash = await verifiedXpDigest(lesson.exercises, 'north', BUNDLED);
  // Cùng đầu vào UTF-8 cho adapter RN, không phụ thuộc WebCrypto.
  const adapted = await verifiedXpDigest(lesson.exercises, 'north', BUNDLED, s => createHash('sha256').update(s, 'utf8').digest('hex'));
  assert.equal(adapted, hash);
  const plan = { revision: rev, kind: 'lesson', target: lesson.id, dialect: 'north', contentHash: hash };
  const ticket = json(await post(a,'start',plan));
  assert.ok(ticket.run);
  const body = { ...plan, run: ticket.run };
  const row = async (run = ticket.run) => (await db.select().from(schema.verifiedXpRuns).where(eq(schema.verifiedXpRuns.id,run)))[0];
  const rows = () => db.select().from(schema.verifiedXpRuns);

  // Real Gateway DSP fixture, no recorded learner audio or external speech service.
  await db.insert(schema.consents).values({ userId: a.userId, key: 'voice', version: '4', grantedAt: clock.now });
  const ranked = lesson.exercises.filter(x => x.type !== 'teach' && x.type !== 'trace');
  const slot = ranked.findIndex(x => x.type === 'tone');
  const f0s = PitchReferenceFlyweight.get(ranked[slot].tone).contour;
  let phase = 0;
  const pcm = Float32Array.from({ length: 16000 }, (_,i) => {
    const q = i / 16000 * (f0s.length - 1), k = Math.floor(q);
    phase += 2 * Math.PI * 180 * Math.pow(2, ((f0s[k] ?? 0) + ((f0s[k+1] ?? f0s[k] ?? 0) - (f0s[k] ?? 0)) * (q-k)) / 16000);
    return Math.sin(phase) * 0.58;
  });
  const boundary = 'verified-resume-local-pcm';
  const fields = Object.entries({ run: ticket.run, slot }).map(([name,value]) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('');
  const audio = Buffer.from(encodeWav(pcm,16000));
  const multipart = Buffer.concat([Buffer.from(fields + `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="synthetic.wav"\r\nContent-Type: audio/wav\r\n\r\n`), audio, Buffer.from(`\r\n--${boundary}--\r\n`)]);
  assert.deepEqual(json(await call(a,'POST','/v1/diligence/tone',multipart,app,{'content-type':'multipart/form-data; boundary='+boundary})), { recorded: true });
  const before = await row();
  assert.equal(typeof before.speech[slot], 'boolean');
  const beforeRows = await rows();
  clock.now = new Date(+clock.now + 5*3_600_000);
  for (let i=0;i<2;i++) {
    const res = await post(a,'resume',body);
    assert.equal(res.headers['cache-control'],'private, no-store');
    assert.deepEqual(json(res),ticket);
  }
  assert.deepEqual(await row(), before);
  assert.deepEqual(await rows(), beforeRows);

  for (const bad of [
    { ...body, run: randomUUID() }, { ...body, revision: randomUUID() },
    { ...body, kind: 'test' }, { ...body, target: 'u2l1' },
    { ...body, dialect: 'central' }, { ...body, contentHash: '0'.repeat(64) },
  ]) assert.equal(json(await post(a,'resume',bad)),null);
  assert.equal(json(await post(b,'resume',{ ...body, revision: revB })),null);
  assert.equal(json(await post(b,'resume',body)),null);
  assert.equal((await post(a,'resume',{ ...body, xp: 30 })).statusCode,400);
  assert.equal((await post(undefined,'resume',body)).statusCode,401);
  assert.equal((await post(a,'resume',body,disabled)).statusCode,404);
  assert.deepEqual(await row(), before);
  assert.deepEqual(await rows(), beforeRows);

  // Hoàn tất bằng dữ liệu hợp đồng thật; speech proof đã chấm còn nguyên sau resume.
  const result = json(await post(a,'finish',{ run:ticket.run, answers: ranked.map(()=>null) }));
  assert.ok(result.xp > 0);
  assert.deepEqual(json(await post(a,'finish',{ run:ticket.run, answers: ranked.map(()=>null) })),result);
  const completed = await row();
  assert.equal(json(await post(a,'resume',body)),null);
  assert.deepEqual(await row(), completed);

  const expiredTicket = json(await post(a,'start',plan));
  const expiredBody = {...plan, run:expiredTicket.run};
  const expiredBefore = await row(expiredTicket.run);
  clock.now = new Date(+clock.now + 30*86_400_000);
  assert.equal(json(await post(a,'resume',expiredBody)),null);
  assert.deepEqual(await row(expiredTicket.run), expiredBefore);
  const revoked = await choice(a,false,rev);
  const newRev = await choice(a,true,revoked);
  assert.notEqual(newRev,rev);
  assert.equal(json(await post(a,'resume',expiredBody)),null);
  assert.equal(json(await post(a,'resume',{...expiredBody,revision:newRev})),null);

  // Even a replacement release containing the same questions is not the run's original pinned release.
  const newPlan = { ...plan, revision: newRev };
  const pinnedTicket = json(await post(a,'start',newPlan));
  const pinned = await row(pinnedTicket.run);
  const [release] = await db.select().from(schema.contentReleases).where(eq(schema.contentReleases.version,pinned.version));
  assert.ok(release);
  const newer = release.version + 100;
  await db.insert(schema.contentReleases).values({
    ...release, version: newer, publishedAt: clock.now,
    manifest: { ...release.manifest, version: newer, publishedAt: clock.now.toISOString() }
  });
  const pinnedBody = {...newPlan,run:pinnedTicket.run};
  assert.deepEqual(json(await post(a,'resume',pinnedBody)),pinnedTicket);
  await db.delete(schema.contentReleases).where(eq(schema.contentReleases.version,pinned.version));
  assert.equal(json(await post(a,'resume',pinnedBody)),null);
  assert.deepEqual(await row(pinnedTicket.run),pinned);
});
