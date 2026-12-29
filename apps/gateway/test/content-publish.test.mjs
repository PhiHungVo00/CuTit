import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import { BUNDLED, findMedia, findSyllable, findWord, getCourse, setContentSource, speakableTexts } from '@vietlearning/content';
import { ContentManifestSchema, MIN_APP_BUILD_BY_TYPE, UnitPackSchema, SharedPackSchema } from '@vietlearning/contracts/course';
import { createDbProvider, schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { publish, rollback, stableStringify } from '../dist/services/content/publish.js';
import { releasedAudioPack } from '../dist/services/content/audioPacks.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { makeApp } from './helpers.mjs';

const { contentEntries, contentReleases } = schema;
const NOW = new Date('2026-12-09T00:00:00Z');
const sha = (s) => createHash('sha256').update(s).digest('hex');

async function setup() {
  const provider = createDbProvider({ DATABASE_URL: undefined, PGLITE_DIR: 'memory://' });
  const db = await provider.get();
  const dir = mkdtempSync(join(tmpdir(), 'pub-blob-'));
  const blob = new FsBlobStore(dir);
  return { provider, db, blob, dir, close: async () => { await provider.close(); rmSync(dir, { recursive: true, force: true }); } };
}
afterEach(() => setContentSource(BUNDLED));

const approvedUnits = BUNDLED.course.units.filter((u) => u.reviewed !== false);
const readBlobJson = async (blob, hash) => {
  const got = await blob.get(`content/packs/${hash}.json`);
  const chunks = [];
  for await (const c of got.stream) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
};

test('seed rồi phát hành: bản 1, manifest hợp lệ, số unit = số unit đã duyệt, gói khớp băm', async () => {
  const s = await setup();
  try {
    const r = await seedAndPublish(s.db, s.blob, { now: NOW });
    assert.equal(r.version, 1);
    const [row] = await s.db.select().from(contentReleases);
    const manifest = ContentManifestSchema.parse(row.manifest);
    assert.deepEqual(Object.keys(manifest.units).sort(), approvedUnits.map((u) => u.id).sort());
    for (const [id, u] of Object.entries(manifest.units)) {
      const body = await readBlobJson(s.blob, u.hash);
      assert.equal(sha(body), u.hash);
      const pack = UnitPackSchema.parse(JSON.parse(body));
      assert.equal(pack.unit.id, id);
      assert.deepEqual(Object.keys(u.lessons), pack.unit.lessons.map((l) => l.id));
    }
    SharedPackSchema.parse(JSON.parse(await readBlobJson(s.blob, manifest.shared.hash)));
    assert.deepEqual(Object.fromEntries(Object.entries(manifest.units).map(([id, { order }]) => [id, order])), {
      u0a: 0, u0b: 1, u0c: 2, u0d: 3, u0e: 4, u0f: 5, u0g: 6, u1: 7, u2: 8, u3: 9,
    });
    const intro = UnitPackSchema.parse(JSON.parse(await readBlobJson(s.blob, manifest.units.u0a.hash)));
    assert.equal(intro.unit.lessons[0].id, 'u0al1');
    assert.equal(intro.unit.lessons.length, 7);
    assert.equal(intro.unit.testOut.length, 8);
    const consonants = UnitPackSchema.parse(JSON.parse(await readBlobJson(s.blob, manifest.units.u0c.hash)));
    assert.equal(consonants.unit.lessons.length, 12);
    assert.equal(consonants.unit.testOut.length, 12);
    assert.equal(findSyllable('y6')?.text, 'dê');
    assert.equal(findSyllable('y6').image, 'm3');
    for (const { id, file } of BUNDLED.media) {
      assert.equal(findMedia(id)?.file, file, id);
    }
    assert.equal(await s.blob.exists('content/media/packs/u0c.json'), false);
    const { releasedMediaPack } = await import('../dist/services/content/publish.js');
    assert.deepEqual((await releasedMediaPack(s.db, 'u0c', 1)).items,
      Object.fromEntries(BUNDLED.media.map(({ id, file }) => [id, file])));
  } finally {
    await s.close();
  }
});

test('chương nháp vẫn ẩn, tranh nháp giữ câu và tiếng để học bằng âm thanh', async () => {
  const s = await setup();
  try {
    const draft = {
      id: 'm9001', kind: 'image', source: 'ai', license: 'Fixture', credit: 'Fixture',
      altVi: 'Tranh thử', altEn: 'Test image', reviewed: false,
    };
    const target = { kind: 'syllable', id: 'y9001' };
    const ref = { type: 'pickImage', target };
    const bundle = structuredClone(BUNDLED);
    const draftUnit = bundle.course.units.find(({ id }) => id === 'u0b');
    draftUnit.reviewed = false;
    bundle.media.push(draft);
    bundle.syllables.push({ id: target.id, text: 'dê', onset: 'l16', rime: 'l7', tone: 'ngang', image: draft.id, reviewed: true });
    bundle.course.units.find(({ id }) => id === 'u0c').lessons[0].exercises.push(ref);
    await seedFromBundled(s.db, { bundle, now: NOW });
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    assert.ok(!('u0b' in out.manifest.units), 'chủ đề Nhập môn chưa duyệt vẫn ẩn');
    const pack = UnitPackSchema.parse(JSON.parse(await readBlobJson(s.blob, out.manifest.units.u0c.hash)));
    assert.deepEqual(pack.unit.lessons[0].exercises.at(-1), ref);
    assert.equal(findSyllable(target.id)?.text, 'dê');
    assert.equal(findSyllable(target.id).image, undefined);
    assert.equal(findMedia(draft.id), undefined);
  } finally {
    await s.close();
  }
});

test('điểm cần soi 1: từ đã duyệt đang có bản nháp sửa dở — bản phát hành vẫn dùng bản duyệt cũ', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const w = BUNDLED.words[0];
    await s.db.insert(contentEntries).values({ id: w.id, kind: 'word', rev: 2, status: 'draft', origin: 'manual', doc: { ...w, vi: 'ĐANG SỬA' } });
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    const all = (await Promise.all([...Object.values(out.manifest.units).map((u) => u.hash), out.manifest.shared.hash].map((h) => readBlobJson(s.blob, h)))).join('');
    assert.ok(all.includes(JSON.stringify(w.vi)), 'có bản đã duyệt');
    assert.ok(!all.includes('ĐANG SỬA'), 'không lấy nháp');
  } finally {
    await s.close();
  }
});

test('điểm cần soi 5: phát hành hai lần liền không đổi gì — số phiên bản tăng, mọi hash giữ nguyên', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const a = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    const b = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(a.ok && b.ok);
    assert.deepEqual([a.version, b.version], [2, 3]);
    const hashes = (m) => ({ ...Object.fromEntries(Object.entries(m.units).map(([k, u]) => [k, u.hash])), shared: m.shared.hash });
    const [r1] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 1));
    assert.deepEqual(hashes(a.manifest), hashes(r1.manifest));
    assert.deepEqual(hashes(b.manifest), hashes(r1.manifest));
  } finally {
    await s.close();
  }
});

test('bài trỏ tới mục chỉ có bản nháp: bị loại (excluded), phát hành vẫn thành công', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    await s.db.insert(contentEntries).values({ id: 'w9001', kind: 'word', rev: 1, status: 'draft', origin: 'manual', doc: { id: 'w9001', vi: 'mới', en: 'new', reviewed: false } });
    const [unitRow] = await s.db.select().from(contentEntries).where(and(eq(contentEntries.id, 'u1'), eq(contentEntries.status, 'approved')));
    const doc = structuredClone(unitRow.doc);
    doc.lessons.push({ id: 'u1-moi', title: 'Mới', titleEn: 'New', exercises: [{ type: 'meaning', word: 'w9001', dir: 'vi-en' }] });
    await s.db.update(contentEntries).set({ doc }).where(and(eq(contentEntries.id, 'u1'), eq(contentEntries.status, 'approved')));
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    assert.ok(!('u1-moi' in out.manifest.units.u1.lessons));
    assert.deepEqual(out.excluded.filter((e) => e.lessonId), [{ unitId: 'u1', lessonId: 'u1-moi', reason: 'unapproved_ref' }]);
  } finally {
    await s.close();
  }
});

test('bài đã có ở bản trước mà giờ trỏ tới mục không còn bản duyệt: giữ bản cũ của bài và của mục', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const unit = BUNDLED.course.units.find((u) => u.id === 'u1');
    const lesson = unit.lessons.find((l) => l.exercises.some((e) => e.type === 'meaning'));
    const wordId = lesson.exercises.find((e) => e.type === 'meaning').word;
    const w = BUNDLED.words.find((x) => x.id === wordId);
    await s.db.update(contentEntries).set({ status: 'superseded' }).where(and(eq(contentEntries.id, wordId), eq(contentEntries.status, 'approved')));
    await s.db.insert(contentEntries).values({ id: wordId, kind: 'word', rev: 2, status: 'draft', origin: 'manual', doc: { ...w, vi: 'CHƯA DUYỆT' } });
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    assert.ok(lesson.id in out.manifest.units[unit.id].lessons, 'bài cũ còn');
    const all = (await Promise.all([...Object.values(out.manifest.units).map((u) => u.hash), out.manifest.shared.hash].map((h) => readBlobJson(s.blob, h)))).join('');
    assert.ok(all.includes(JSON.stringify(w.vi)) && !all.includes('CHƯA DUYỆT'));
  } finally {
    await s.close();
  }
});

test('tham chiếu hỏng (w99999 không tồn tại): trả errors, không ghi dòng phát hành nào', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const [unitRow] = await s.db.select().from(contentEntries).where(and(eq(contentEntries.id, 'u1'), eq(contentEntries.status, 'approved')));
    const doc = structuredClone(unitRow.doc);
    doc.lessons[0].exercises.push({ type: 'meaning', word: 'w99999', dir: 'vi-en' });
    await s.db.update(contentEntries).set({ doc }).where(and(eq(contentEntries.id, 'u1'), eq(contentEntries.status, 'approved')));
    const before = (await s.db.select().from(contentReleases)).length;
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.equal(out.ok, false);
    assert.deepEqual(out.errors.filter((e) => e.reason === 'broken_ref'), [
      { from: 'u1', to: 'w99999', reason: 'broken_ref', itemId: 'u1', label: doc.title }
    ]);
    assert.equal((await s.db.select().from(contentReleases)).length, before);
  } finally {
    await s.close();
  }
});

test('quay lại: bản mới, rolledBackFrom, hash các unit bằng bản được chọn', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const w = BUNDLED.words[0];
    await s.db.update(contentEntries).set({ doc: { ...w, vi: 'đã đổi' } }).where(and(eq(contentEntries.id, w.id), eq(contentEntries.status, 'approved')));
    const v2 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v2.ok && v2.version === 2);
    const back = await rollback(s.db, s.blob, 1, { actorUserId: null, now: NOW });
    assert.deepEqual(back, { ok: true, version: 3 });
    const rows = await s.db.select().from(contentReleases);
    const by = Object.fromEntries(rows.map((r) => [r.version, r]));
    assert.equal(by[3].rolledBackFrom, 1);
    assert.deepEqual(by[3].manifest.units, by[1].manifest.units);
    assert.equal(findWord(w.id)?.vi, w.vi, 'tiến trình Gateway dùng bản quay lại');
    assert.deepEqual(await rollback(s.db, s.blob, 99, { actorUserId: null, now: NOW }), { ok: false, error: 'not_found' });
  } finally {
    await s.close();
  }
});

test('thứ tự unit: order theo course.unitIds, đổi thứ tự thì order đổi theo và Gateway nạp đúng thứ tự', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const [row1] = await s.db.select().from(contentReleases);
    const orders = (m) => Object.entries(m.units).sort((a, b) => a[1].order - b[1].order).map(([id]) => id);
    assert.deepEqual(orders(row1.manifest), approvedUnits.map((u) => u.id));
    const [course] = await s.db.select().from(contentEntries).where(and(eq(contentEntries.id, 'vi-a1'), eq(contentEntries.status, 'approved')));
    const ids = [...course.doc.unitIds];
    const i = ids.indexOf('u1'), j = ids.indexOf('u2');
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await s.db.update(contentEntries).set({ doc: { id: 'vi-a1', unitIds: ids } }).where(and(eq(contentEntries.id, 'vi-a1'), eq(contentEntries.status, 'approved')));
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    assert.deepEqual(orders(out.manifest), ids.filter((id) => id in out.manifest.units));
    assert.deepEqual(getCourse().units.map((u) => u.id), orders(out.manifest));
  } finally {
    await s.close();
  }
});

test('build tối thiểu: bài dùng dạng bài mới ghi vào manifest.lessons và manifest.testOut', async () => {
  const s = await setup();
  const saved = { ...MIN_APP_BUILD_BY_TYPE };
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const unit = approvedUnits[0];
    const withSpeak = unit.lessons.find((l) => l.exercises.some((e) => e.type === 'speak'));
    MIN_APP_BUILD_BY_TYPE.speak = 7;
    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    if (withSpeak) assert.equal(out.manifest.units[unit.id].lessons[withSpeak.id], 7);
    const testOutHasSpeak = (u) => u.testOut.some((e) => e.type === 'speak');
    for (const u of approvedUnits) assert.equal(out.manifest.units[u.id].testOut, testOutHasSpeak(u) ? 7 : 0);
  } finally {
    Object.assign(MIN_APP_BUILD_BY_TYPE, saved);
    await s.close();
  }
});

test('Gateway khởi động lại trên cùng DB thấy mục của bản mới nhất', async () => {
  const s = await setup();
  try {
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const w = BUNDLED.words[0];
    await s.db.update(contentEntries).set({ doc: { ...w, vi: 'bản mới nhất' } }).where(and(eq(contentEntries.id, w.id), eq(contentEntries.status, 'approved')));
    assert.ok((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).ok);
    setContentSource(BUNDLED);
    assert.equal(findWord(w.id)?.vi, w.vi);
    const app = await makeApp({}, { db: s.provider, blob: s.blob });
    await app.contentReady;
    assert.equal(findWord(w.id)?.vi, 'bản mới nhất');
    await app.close();
  } finally {
    await s.close();
  }
});

test('GET /v1/content/manifest và /packs: 404 khi chưa có bản, 200 + ETag + 304, gói bất biến', async () => {
  const s = await setup();
  const app = await makeApp({}, { db: s.provider, blob: s.blob });
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/content/manifest' })).statusCode, 404);
    await seedAndPublish(s.db, s.blob, { now: NOW });
    const r = await app.inject({ method: 'GET', url: '/v1/content/manifest' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers.etag, '"v1"');
    assert.equal(r.headers['cache-control'], 'no-cache');
    const manifest = ContentManifestSchema.parse(r.json());
    assert.equal(Object.keys(manifest.units).length, approvedUnits.length);
    const again = await app.inject({ method: 'GET', url: '/v1/content/manifest', headers: { 'if-none-match': '"v1"' } });
    assert.equal(again.statusCode, 304);

    const hash = Object.values(manifest.units)[0].hash;
    const p = await app.inject({ method: 'GET', url: `/v1/content/packs/${hash}.json` });
    assert.equal(p.statusCode, 200);
    assert.equal(sha(p.body), hash);
    assert.match(p.headers['cache-control'], /immutable/);
    assert.equal(p.headers['cross-origin-resource-policy'], 'cross-origin');
    const orphan = '0'.repeat(64);
    await s.blob.put(`content/packs/${orphan}.json`, Readable.from(['{}']), { contentType: 'application/json', maxBytes: 2 });
    for (const bad of ['xyz.json', `${hash.slice(1)}.json`, `${hash.toUpperCase()}.json`, `${'0'.repeat(64)}.json`]) {
      assert.equal((await app.inject({ method: 'GET', url: `/v1/content/packs/${bad}` })).statusCode, 404, bad);
    }
  } finally {
    await app.close();
    await s.close();
  }
});

test('phát hành lỗi giữa lúc ghi gói dọn tệp đã ghi, lần sau vẫn cấp bản 1', async (t) => {
  const s = await setup();
  try {
    await seedFromBundled(s.db, { now: NOW });
    const put = s.blob.put.bind(s.blob);
    let writes = 0;
    const mock = t.mock.method(s.blob, 'put', async (...args) => {
      if (++writes === 2) throw new Error('write failed');
      return put(...args);
    });
    await assert.rejects(publish(s.db, s.blob, { actorUserId: null, now: NOW }), /write failed/);
    assert.equal(await s.blob.totalBytes('content/packs/'), 0);
    assert.equal((await s.db.select().from(contentReleases)).length, 0);
    mock.mock.restore();
    assert.equal((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).version, 1);
  } finally {
    await s.close();
  }
});

test('đọc nội dung để chuẩn bị phát hành trong giao dịch giữ khóa', async (t) => {
  const s = await setup();
  try {
    await seedFromBundled(s.db, { now: NOW });
    t.mock.method(s.db, 'selectDistinct', () => assert.fail('chuẩn bị ngoài giao dịch'));
    assert.equal((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).version, 1);
  } finally {
    await s.close();
  }
});

test('bản đồ âm thanh chỉ đổi sau khi phát hành và giữ được bản cũ', async () => {
  const s = await setup();
  const audio = schema.contentAudio;
  const text = speakableTexts('u0a', 'north')[0];
  const name = 'u0a-north';
  const first = 'a'.repeat(64);
  const second = 'b'.repeat(64);
  const entry = (sha256) => ({ sha256, blobKey: 'content/audio/' + sha256 + '.wav',
    text, dialect: 'north', status: 'approved', origin: 'seed' });
  try {
    assert.equal(await releasedAudioPack(s.db, name), undefined);
    await seedFromBundled(s.db, { now: NOW });
    await s.db.insert(audio).values(entry(first));
    await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    await s.db.update(audio).set({ status: 'superseded' }).where(eq(audio.sha256, first));
    await s.db.insert(audio).values(entry(second));
    assert.equal((await releasedAudioPack(s.db, name)).items[text], first);
    await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.equal((await releasedAudioPack(s.db, name, 1)).items[text], first);
    assert.equal((await releasedAudioPack(s.db, name)).items[text], second);
    assert.equal(await releasedAudioPack(s.db, name, 3), null);
    assert.equal(await s.blob.exists('content/audio/packs/u0a-north.json'), false);
  } finally {
    await s.close();
  }
});

test('HTTP /audio/packs và /media/packs đọc theo bản đã chốt, bỏ gói ghi đè cũ trong kho và hỗ trợ ?v=', async () => {
  const s = await setup();
  const audioDir = join(s.dir, 'local-audio');
  const mediaDir = join(s.dir, 'local-media');
  mkdirSync(join(audioDir, 'packs'), { recursive: true });
  mkdirSync(join(mediaDir, 'packs'), { recursive: true });
  const localAudio = { version: 1, pack: 'u0a', dialect: 'north', model: 'bundled', voice: 'bundled', items: { local: 'c'.repeat(64) } };
  const localMedia = { items: { local: `${'c'.repeat(64)}.svg` } };
  writeFileSync(join(audioDir, 'packs', 'u0a-north.json'), JSON.stringify(localAudio));
  writeFileSync(join(mediaDir, 'packs', 'u0a.json'), JSON.stringify(localMedia));
  await s.blob.put('content/audio/packs/u0a-north.json', Readable.from([JSON.stringify({ stale: true })]), {
    contentType: 'application/json', maxBytes: 128,
  });
  await s.blob.put('content/media/packs/u0a.json', Readable.from([JSON.stringify({ stale: true })]), {
    contentType: 'application/json', maxBytes: 128,
  });
  const app = await makeApp({ TTS_AUDIO_DIR: audioDir, MEDIA_DIR: mediaDir }, { db: s.provider, blob: s.blob });
  try {
    // Chưa có bản phát hành: bỏ qua gói ghi đè cũ trong BlobStore, dùng tài nguyên mang sẵn.
    const preAudio = await app.inject({ method: 'GET', url: '/audio/packs/u0a-north.json' });
    assert.equal(preAudio.statusCode, 200, preAudio.body);
    assert.deepEqual(preAudio.json(), localAudio);
    const preMedia = await app.inject({ method: 'GET', url: '/media/packs/u0a.json' });
    assert.equal(preMedia.statusCode, 200, preMedia.body);
    assert.deepEqual(preMedia.json(), localMedia);

    const audio = schema.contentAudio;
    const text = speakableTexts('u0a', 'north')[0];
    const first = 'a'.repeat(64);
    const second = 'b'.repeat(64);
    const audioRow = (sha256) => ({
      sha256, blobKey: `content/audio/${sha256}.wav`, text, dialect: 'north', status: 'approved', origin: 'seed',
    });
    await seedFromBundled(s.db, { now: NOW });
    await s.db.insert(audio).values(audioRow(first));
    assert.equal((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).version, 1);

    const a1 = await app.inject({ method: 'GET', url: '/audio/packs/u0a-north.json' });
    assert.equal(a1.statusCode, 200, a1.body);
    assert.equal(a1.json().items[text], first);
    const m1 = await app.inject({ method: 'GET', url: '/media/packs/u0c.json' });
    assert.equal(m1.statusCode, 200, m1.body);
    assert.deepEqual(m1.json().items, Object.fromEntries(BUNDLED.media.map(({ id, file }) => [id, file])));

    // Đổi bản âm thanh và tranh rồi phát hành v2.
    await s.db.update(audio).set({ status: 'superseded' }).where(eq(audio.sha256, first));
    await s.db.insert(audio).values(audioRow(second));
    const media = BUNDLED.media[0];
    const updatedFile = `${'d'.repeat(64)}.svg`;
    await s.blob.put(`content/media/${updatedFile}`, Readable.from(['<svg/>']), { contentType: 'image/svg+xml', maxBytes: 16 });
    await s.db.update(contentEntries).set({ doc: { ...media, file: updatedFile } })
      .where(and(eq(contentEntries.id, media.id), eq(contentEntries.status, 'approved')));
    assert.equal((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).version, 2);

    const a2 = await app.inject({ method: 'GET', url: '/audio/packs/u0a-north.json' });
    assert.equal(a2.statusCode, 200, a2.body);
    assert.equal(a2.json().items[text], second);
    const aV1 = await app.inject({ method: 'GET', url: '/audio/packs/u0a-north.json?v=1' });
    assert.equal(aV1.statusCode, 200, aV1.body);
    assert.equal(aV1.json().items[text], first);
    const m2 = await app.inject({ method: 'GET', url: '/media/packs/u0c.json' });
    assert.equal(m2.statusCode, 200, m2.body);
    assert.equal(m2.json().items[media.id], updatedFile);
    const mV1 = await app.inject({ method: 'GET', url: '/media/packs/u0c.json?v=1' });
    assert.equal(mV1.statusCode, 200, mV1.body);
    assert.equal(mV1.json().items[media.id], media.file);

    // Gói thiếu ở bản đã chốt: không đọc kho ghi đè cũ. Hỏi số bản không có gói thì 404.
    await s.blob.put('content/audio/packs/u99-north.json', Readable.from([JSON.stringify({ stale: true })]), {
      contentType: 'application/json', maxBytes: 128,
    });
    await s.blob.put('content/media/packs/u99.json', Readable.from([JSON.stringify({ stale: true })]), {
      contentType: 'application/json', maxBytes: 128,
    });
    writeFileSync(join(audioDir, 'packs', 'u99-north.json'), JSON.stringify(localAudio));
    writeFileSync(join(mediaDir, 'packs', 'u99.json'), JSON.stringify(localMedia));
    // Không kèm số bản thì gói mang sẵn vẫn phục vụ được, như trước khi phát hành.
    for (const [url, bundled] of [['/audio/packs/u99-north.json', localAudio], ['/media/packs/u99.json', localMedia]]) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 200, url);
      assert.deepEqual(res.json(), bundled);
    }
    for (const url of [
      '/audio/packs/u99-north.json?v=1',
      '/media/packs/u99.json?v=1',
      '/audio/packs/u0a-north.json?v=3',
      '/media/packs/u0c.json?v=3',
    ]) {
      assert.equal((await app.inject({ method: 'GET', url })).statusCode, 404, url);
    }
    for (const url of [
      '/audio/packs/u0a-north.json?v=0',
      '/media/packs/u0c.json?v=bad',
    ]) {
      assert.equal((await app.inject({ method: 'GET', url })).statusCode, 400, url);
    }

    // Quay lại v1 -> đường dẫn mặc định trả lại bản 1.
    assert.deepEqual(await rollback(s.db, s.blob, 1, { actorUserId: null, now: NOW }), { ok: true, version: 3 });
    const a3 = await app.inject({ method: 'GET', url: '/audio/packs/u0a-north.json' });
    assert.equal(a3.statusCode, 200, a3.body);
    assert.equal(a3.json().items[text], first);
    const m3 = await app.inject({ method: 'GET', url: '/media/packs/u0c.json' });
    assert.equal(m3.statusCode, 200, m3.body);
    assert.equal(m3.json().items[media.id], media.file);
  } finally {
    await app.close();
    await s.close();
  }
});

test('chương/bài inactive bị lọc khỏi gói phát hành, snapshot giữ nguyên, XP/chuyên cần/preview không vỡ', async () => {
  const s = await setup();
  try {
    const bundle = structuredClone(BUNDLED);
    const u1 = bundle.course.units.find(({ id }) => id === 'u1');
    const u2 = bundle.course.units.find(({ id }) => id === 'u2');
    const u3 = bundle.course.units.find(({ id }) => id === 'u3');
    const inactiveLessonId = u1.lessons[0].id;
    const activeLessonId = u1.lessons[1].id;
    u1.lessons[0] = { ...u1.lessons[0], inactive: true };
    u2.inactive = true;
    u3.lessons = u3.lessons.map((l) => ({ ...l, inactive: true }));
    await seedFromBundled(s.db, { bundle, now: NOW });

    const out = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(out.ok);
    assert.equal('u2' in out.manifest.units, false);
    assert.equal('u3' in out.manifest.units, false);
    assert.ok('u1' in out.manifest.units);
    assert.equal(inactiveLessonId in out.manifest.units.u1.lessons, false);
    assert.ok(activeLessonId in out.manifest.units.u1.lessons);

    const u1Pack = UnitPackSchema.parse(JSON.parse(await readBlobJson(s.blob, out.manifest.units.u1.hash)));
    assert.equal(u1Pack.unit.lessons.some((l) => l.id === inactiveLessonId), false);
    assert.ok(u1Pack.unit.lessons.some((l) => l.id === activeLessonId));
    assert.equal(getCourse().units.some((u) => u.id === 'u2' || u.id === 'u3'), false);
    assert.equal(getCourse().units.find((u) => u.id === 'u1').lessons.some((l) => l.id === inactiveLessonId), false);

    // Snapshot trong DB vẫn giữ nguyên bản đã duyệt (kèm cờ inactive).
    const [row] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 1));
    assert.equal(row.snapshot.course.units.find((u) => u.id === 'u2').inactive, true);
    assert.equal(row.snapshot.course.units.find((u) => u.id === 'u3').lessons.every((l) => l.inactive === true), true);
    assert.equal(row.snapshot.course.units.find((u) => u.id === 'u1').lessons.find((l) => l.id === inactiveLessonId).inactive, true);

    const { previewRelease, releasedMediaPack } = await import('../dist/services/content/publish.js');
    assert.equal(await releasedMediaPack(s.db, 'u2', 1), null);
    const preview = await previewRelease(s.db, { blob: s.blob });
    assert.deepEqual(preview.changedUnits, []);

    const { gradingPlan: diligencePlan } = await import('../dist/services/social/diligenceScore.js');
    const { gradingPlan: xpPlan } = await import('../dist/services/social/verifiedXpQuestions.js');
    assert.equal(await diligencePlan(s.db, inactiveLessonId, 'north', NOW, 1), null);
    assert.ok(await diligencePlan(s.db, activeLessonId, 'north', NOW, 1));
    assert.equal(await xpPlan(s.db, 'lesson', inactiveLessonId, 'north', NOW, 1), null);
    assert.ok(await xpPlan(s.db, 'lesson', activeLessonId, 'north', NOW, 1));
    assert.equal(await xpPlan(s.db, 'test', 'u2', 'north', NOW, 1), null);
    assert.equal(await xpPlan(s.db, 'test', 'u3', 'north', NOW, 1), null);
    assert.ok(await xpPlan(s.db, 'test', 'u1', 'north', NOW, 1));
  } finally {
    await s.close();
  }
});

test('stableStringify: khóa sắp xếp, không khoảng trắng, bỏ undefined', () => {
  assert.equal(stableStringify({ b: 1, a: [{ d: undefined, c: 'x' }] }), '{"a":[{"c":"x"}],"b":1}');
});
