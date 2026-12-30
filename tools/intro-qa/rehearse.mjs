/** Rehearsal only. No URLs or credentials accepted: writes use Fastify.inject
 * against an in-memory PGlite and a fresh, private local blob directory. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from '../../apps/gateway/test/admin-helpers.mjs';
import { makeApp } from '../../apps/gateway/test/helpers.mjs';
import { seedFromBundled } from '../../apps/gateway/dist/services/content/seed.js';
import { FsBlobStore } from '../../apps/gateway/dist/services/blob/fsBlobStore.js';
import { normalizeImage, storeImage } from '../../apps/gateway/dist/services/content/images.js';
import lessonSample from './approved.json' with {type:'json'};
import chapterAudio from './chapter-audio.json' with {type:'json'};

const scope = process.env.E2E_INTRO_SCOPE ?? 'lesson';
assert(['lesson','chapter'].includes(scope), 'E2E_INTRO_SCOPE must be lesson or chapter');
export const chapter = scope === 'chapter';
export const gatewayPort = chapter ? 43691 : 43871;
export const webPort = gatewayPort + 1;
export const approved = {
  audio: chapter ? { ...lessonSample.audio, ...chapterAudio } : lessonSample.audio,
  images: lessonSample.images,
};
assert.equal(new Set(Object.values(approved.audio)).size, chapter ? 14 : 4);

const hash = data => createHash('sha256').update(data).digest('hex');
// Stop rather than ever using a database from a developer's active shell.
assert(!process.env.DATABASE_URL && !process.env.TEST_DATABASE_URL, 'Run the in-memory check without DATABASE_URL or TEST_DATABASE_URL');
const audioDir = process.env.E2E_APPROVED_AUDIO_DIR;
assert(audioDir, 'Set E2E_APPROVED_AUDIO_DIR to the directory of the required SHA-256 WAVs');
const audio = new Map();
for (const [text, key] of Object.entries(approved.audio)) {
  assert.match(key, /^[a-f0-9]{64}$/);
  const data = await readFile(join(audioDir, key + '.wav'));
  assert.equal(hash(data), key, text);
  audio.set(text, data);
}
const dataDir = new URL('../../packages/content/src/data/course/', import.meta.url);
const unit = JSON.parse(await readFile(new URL('unit-0a.json', dataDir), 'utf8'));
const [lesson] = unit.lessons;
assert.equal(lesson.id, 'u0al1');
assert.equal(lesson.exercises.length, 10);
const media = JSON.parse(await readFile(new URL('media.json', dataDir), 'utf8'));
const scratch = await mkdtemp(join(tmpdir(), 'cutit-u0a-rehearsal-'));
const env = {
  BLOB_DIR: join(scratch, 'blobs'), TTS_AUDIO_DIR: join(scratch, 'empty-audio'), MEDIA_DIR: join(scratch, 'empty-media'),
  PGLITE_DIR: 'memory://', CORS_ORIGIN: 'http://localhost:' + webPort, AUTH_RATE_LIMIT_PER_MINUTE: '1000',
};
let ctx;
const blob = new FsBlobStore(env.BLOB_DIR);
let learner;
async function close() {
  try {
    await learner?.close();
  } finally {
    try {
      await ctx?.close();
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
async function staff(name, role) {
  await registerUser(ctx, name);
  await grant(ctx, name, role);
  return bearer((await enrollFully(ctx, name)).accessToken);
}
async function admin(headers, method, path, payload, status = 200) {
  const res = await ctx.app.inject({ method, url: '/admin/v1/content' + path, headers, payload });
  assert.equal(res.statusCode, status, method + ' ' + path + ' ' + res.statusCode + ': ' + (res.statusCode >= 400 ? res.body.slice(0,400) : ''));
  return res.json();
}
async function readPublic(path) {
  const r = await ctx.app.inject({ method: 'GET', url: path });
  assert.equal(r.statusCode, 200, path);
  return r;
}
async function rehearse() {
  ctx = await makeAdminApp(env);
  await ctx.app.contentReady;
  // Seed a copy into an empty test database. Never truncate an existing draft.
  const { BUNDLED } = await import('../../packages/content/dist/index.js');
  const bundle = structuredClone(BUNDLED);
  const index = bundle.course.units.findIndex(u => u.id === 'u0a');
  assert.deepEqual(bundle.course.units[index], unit);
  assert.equal(unit.lessons.length, 6);
  assert.equal(unit.testOut.length, 8);
  // Recreate the draft baseline in memory even when the bundled chapter is approved.
  const draft = { ...unit, reviewed: false };
  const doc = chapter ? draft : { ...draft, lessons: [lesson], testOut: [] };
  bundle.course.units[index] = doc;
  // Giữ phạm vi gói đối chiếu u0a đã duyệt, kể cả khi khóa có thêm chương và vần.
  bundle.course.units = bundle.course.units.filter(({ id, group }) => id === 'u0a' || group !== 'intro');
  bundle.letters = bundle.letters.map(letter => ({ ...letter, reviewed: false }));
  bundle.rimes = bundle.rimes.map(rime => ({ ...rime, reviewed: false }));
  bundle.syllables = bundle.syllables.map(syllable => ({ ...syllable, reviewed: false }));
  bundle.media = bundle.media.map(({ file: _file, ...asset }) => ({ ...asset, reviewed: false }));
  await seedFromBundled(await ctx.db(), { now: ctx.clock(), bundle });
  const author = await staff('demo.author', 'reviewer');
  const reviewer = await staff('demo.review', 'reviewer');
  const baseline = await admin(reviewer, 'POST', '/release');
  assert.equal(baseline.version, 1);
  const first = (await readPublic('/v1/content/manifest')).json();
  assert(!first.units.u0a, 'draft visible in baseline');
  assert.deepEqual(Object.fromEntries(Object.entries(first.units).map(([id, unit]) => [id, unit.order])),
    { u1: 0, u2: 1, u3: 2 });

  // The generic upload handler recompresses images. Preserve these exact
  // reviewed bytes through the existing file store before editing m1/m2.
  const transformed = [];
  for (const [id, key] of Object.entries(approved.images)) {
    const bytes = await readFile(new URL('../media/source/' + id + '.webp', import.meta.url));
    assert.equal(hash(bytes), key, id);
    if (hash(await normalizeImage(bytes)) !== key) transformed.push(id);
    const file = await storeImage(blob, bytes, 'webp', 10 * 1024 * 1024);
    assert.equal(file, key + '.webp');
    const doc = { ...media.find(m => m.id === id), file };
    const edited = await admin(author, 'PUT', '/items/' + id, { baseRev:1, doc });
    assert.equal(edited.current.status, 'approved');
  }
  console.log('Image normalization changes hashes:', transformed);
  for (const [text, bytes] of audio) {
    const boundary = 'intro-synthetic-audio';
    const field = (k,v) => '--' + boundary + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + v + '\r\n';
    const payload = Buffer.concat([
      Buffer.from(field('text',text) + field('dialect','north') + field('origin','upload')
        + '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="sample.wav"\r\nContent-Type: audio/wav\r\n\r\n'),
      bytes, Buffer.from('\r\n--' + boundary + '--\r\n')
    ]);
    const uploaded = await admin({ ...author, 'content-type': 'multipart/form-data; boundary=' + boundary }, 'POST', '/audio', payload, 201);
    assert.equal(uploaded.status, 'in_review');
    assert.equal(uploaded.key, approved.audio[text]);
    const path = '/audio/' + uploaded.id + '/approve';
    assert.equal((await admin(author, 'POST', path, undefined, 403)).error, 'self_review');
    assert.equal((await admin(reviewer, 'POST', path)).status, 'approved');
  }
  // Keep the distractor pool; don't submit unrelated drafts or dialogues.
  const letters = chapter ? Array.from({length:14}, (_,i) => 'l' + (i+1)) : ['l1','l2','l3','l4','l14'];
  const selected = [...letters, 'y1','y2','y3','y4','u0a'];
  for (const id of selected) {
    const path = '/items/' + id;
    await admin(author, 'POST', path + '/submit');
    assert.equal((await admin(author, 'POST', path + '/approve', undefined, 403)).error, 'self_review');
    assert.equal((await admin(reviewer, 'POST', path + '/approve')).current.status, 'approved');
  }
  // Keep the six-lesson draft intact alongside the candidate.
  const candidate = (await admin(author, 'GET', '/items/u0a')).approved;
  assert.deepEqual(candidate.doc, { ...doc, reviewed: true });
  await admin(author, 'PUT', '/items/u0a', { baseRev: candidate.rev, doc: draft });
  async function assertSeparated() {
    const { current, approved } = await admin(author, 'GET', '/items/u0a');
    assert.equal(current.status, 'draft');
    assert.equal(current.rev, candidate.rev + 1);
    assert.deepEqual(current.doc, draft);
    assert.deepEqual(approved, candidate);
    assert.deepEqual(BUNDLED.course.units[index], unit);
  }
  await assertSeparated();
  const preview = await admin(reviewer, 'GET', '/release/preview');
  assert.deepEqual(preview.errors, []);
  assert.deepEqual(preview.excluded, []);
  assert(preview.changedUnits.some(u=>u.id==='u0a'));
  assert.deepEqual(preview.added.map(x=>x.id).sort(), [...selected.filter(id=>id!=='u0a'),'m1','m2'].sort());
  const next = await admin(reviewer,'POST','/release');
  assert.equal(next.version, 2);
  await assertSeparated();
  assert.deepEqual(next.excluded, []);
  const manifest = (await readPublic('/v1/content/manifest')).json();
  assert.equal(manifest.units.u0a.hash, chapter
    ? '5a62b5331a54d9e2c144f21b00ee417b696693d840232e85368a6b6fa10ee8b5'
    : 'dd1efa94c73be22d9847ef8dc9a5b5babbf22ebae5a8deaf7279faec59d2c613', 'approved lesson differs');
  assert.equal(manifest.shared.hash, chapter
    ? '2f99202b5f212394dd4ad55c2ceb0bd5873f1173bc31888445eb8c575c0b24f6'
    : 'f26668510ccddbbcc402358eb069beeb2f328930b9d675ecc63826a31ae7f91e', 'shared distractor pool differs');
  assert.equal(manifest.units.u0a.order, 0);
  assert.deepEqual(Object.fromEntries(Object.entries(manifest.units).map(([id, unit]) => [id, unit.order])),
    { u0a: 0, u1: 1, u2: 2, u3: 3 });
  assert.deepEqual(Object.keys(manifest.units.u0a.lessons), doc.lessons.map(l => l.id));
  for (const [id,u] of Object.entries(first.units)) assert.equal(manifest.units[id].hash, u.hash, id);
  let intro,shared;
  for (const [id,u] of Object.entries({...manifest.units, shared:manifest.shared})) {
    const r = await readPublic('/v1/content/packs/' + u.hash + '.json');
    assert.equal(hash(r.rawPayload), u.hash);
    const raw = r.json();
    assert.equal((id === 'shared' ? raw : raw.items).dialogues?.length ?? 0, 0);
    if (id === 'u0a') intro = raw;
    if (id === 'shared') shared = raw;
  }
  assert.deepEqual(Object.keys(manifest.units).sort(), [...Object.keys(first.units), "u0a"].sort());
  assert.deepEqual(intro.unit, {...doc, reviewed:true});
  for (const [kind,ids] of Object.entries({ letters, syllables:['y1','y2','y3','y4'], media:['m1','m2'] })) {
    const entries=[...(intro.items[kind]??[]), ...(shared[kind]??[])];
    assert.deepEqual(entries.map(e=>e.id).sort(), ids.sort());
    assert(entries.every(e=>e.reviewed));
  }
  const voice = (await readPublic('/audio/packs/u0a-north.json')).json().items;
  assert.deepEqual(voice, approved.audio);
  for (const key of Object.values(voice)) assert.equal(hash((await readPublic('/audio/' + key + '.wav')).rawPayload), key);
  const images = (await readPublic('/media/packs/u0a.json')).json().items;
  assert.deepEqual(Object.keys(images).sort(), ['m1','m2']);
  for (const [id,file] of Object.entries(images)) assert.equal(hash((await readPublic('/media/' + file)).rawPayload), approved.images[id]);
  console.log('QA in-memory only:', {
    selfReviewsRejected: audio.size + selected.length, lessons: doc.lessons.length,
    testOut: doc.testOut.length, exactWavs: audio.size, exactWebPs: 2, unit: manifest.units.u0a.hash,
  });
}
export async function withCandidate(check) {
  try {
    await rehearse();
    // Never bind the test admin surface. The learner app alone listens on loopback.
    learner = await makeApp(env, {db:ctx.dbp});
    await learner.contentReady;
    await learner.listen({host:'localhost', port:gatewayPort});
    await check();
  } finally { await close(); }
}
if (process.argv.includes('--check-only')) {
  try { await rehearse(); } finally { await close(); }
}
