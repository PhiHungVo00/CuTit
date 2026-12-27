import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { BUNDLED } from '@vietlearning/content';
import { ContentBundleSchema } from '@vietlearning/contracts/course';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { seedFromBundled, seedLearnerContent } from '../dist/services/content/seed.js';
import { allApproved, allocateId, getApproved, getEditing, listCurrent, loadApproved } from '../dist/services/content/repo.js';
import { memDb } from './content-helpers.mjs';

const total = (b) =>
  1 + b.course.units.length + b.words.length + b.sentences.length + b.letters.length + b.rimes.length + b.syllables.length +
  b.media.length + b.situations.length + b.stories.length + b.dialogues.length;

test('seed: số dòng theo loại bằng số mục trong BUNDLED; chạy lại thì bỏ qua', async () => {
  const { db, schema, close } = await memDb();
  try {
    const r = await seedFromBundled(db);
    assert.equal(r.skipped, false);
    assert.equal(r.entries, total(BUNDLED));
    const rows = await db.select().from(schema.contentEntries);
    const by = (k) => rows.filter((x) => x.kind === k).length;
    assert.equal(by('word'), BUNDLED.words.length);
    assert.equal(by('unit'), BUNDLED.course.units.length);
    assert.equal(by('course'), 1);
    assert.ok(rows.every((x) => x.rev === 1 && x.origin === 'seed'));
    const again = await seedFromBundled(db);
    assert.equal(again.skipped, true);
    assert.equal((await db.select().from(schema.contentEntries)).length, rows.length);
  } finally {
    await close();
  }
});

test('seed: mục reviewed:false thành draft, còn lại approved', async () => {
  const { db, close } = await memDb();
  try {
    const words = [...BUNDLED.words, { id: 'w9998', vi: 'nháp', en: 'draft', reviewed: false }];
    await seedFromBundled(db, { bundle: { ...BUNDLED, words } });
    assert.equal((await getEditing(db, 'w9998'))?.status, 'draft');
    assert.equal(await getApproved(db, 'w9998'), undefined);
    assert.equal((await getApproved(db, BUNDLED.words[0].id))?.status, 'approved');
    // mục draft không vào bundle đã duyệt
    const b = await allApproved(db);
    assert.ok(!b.words.some((w) => w.id === 'w9998'));
  } finally {
    await close();
  }
});

test('allApproved: dựng bundle đúng thứ tự unit của mục course và qua schema; listCurrent ưu tiên bản đang sửa', async () => {
  const { db, schema, close } = await memDb();
  try {
    await seedFromBundled(db);
    const b = await allApproved(db);
    assert.deepEqual(b.course.units.map((u) => u.id), BUNDLED.course.units.filter((u) => u.reviewed !== false).map((u) => u.id));
    assert.ok(ContentBundleSchema.safeParse(b).success);
    // đảo hai unit đầu trong mục course
    const course = await getApproved(db, 'vi-a1');
    const ids = [...course.doc.unitIds];
    [ids[0], ids[1]] = [ids[1], ids[0]];
    await db.update(schema.contentEntries).set({ doc: { id: 'vi-a1', unitIds: ids } }).where(eq(schema.contentEntries.id, 'vi-a1'));
    const approvedUnits = new Set(BUNDLED.course.units.filter((u) => u.reviewed !== false).map((u) => u.id));
    assert.deepEqual((await allApproved(db)).course.units.map((u) => u.id), ids.filter((id) => approvedUnits.has(id)));
    // bản nháp sửa dở
    const w = BUNDLED.words[0];
    await db.insert(schema.contentEntries).values({ id: w.id, kind: 'word', rev: 2, status: 'draft', origin: 'manual', doc: { ...w, vi: 'đã sửa' } });
    const cur = (await listCurrent(db, 'word')).find((r) => r.id === w.id);
    assert.equal(cur.status, 'draft');
    assert.equal((await allApproved(db)).words.find((x) => x.id === w.id).vi, w.vi, 'bundle vẫn dùng bản đã duyệt');
    // unit mồ côi
    const state = await loadApproved(db);
    assert.deepEqual(state.orphanUnits, []);
    assert.deepEqual(state.missingUnits, BUNDLED.course.units.filter((u) => u.reviewed === false).map((u) => u.id));
  } finally {
    await close();
  }
});

test('allocateId: mã lớn hơn mọi mã có sẵn, tăng dần, không dùng lại', async () => {
  const { db, close } = await memDb();
  try {
    await seedFromBundled(db);
    const maxW = Math.max(...BUNDLED.words.map((w) => Number(w.id.slice(1))));
    const a = await allocateId(db, 'word');
    const b = await allocateId(db, 'word');
    assert.equal(a, `w${maxW + 1}`);
    assert.equal(b, `w${maxW + 2}`);
    const cs = Math.max(0, ...BUNDLED.sentences.filter((s) => s.id.startsWith('cs')).map((s) => Number(s.id.slice(2))));
    assert.equal(await allocateId(db, 'sentence'), `cs${cs + 1}`);
    // loại chưa từng có mục: bắt đầu từ 1; mã hội thoại cũ d-u1 không đụng
    assert.match(await allocateId(db, 'dialogue'), /^d\d+$/);
    // song song vẫn ra mã khác nhau
    const many = await Promise.all(Array.from({ length: 5 }, () => allocateId(db, 'story')));
    assert.equal(new Set(many).size, 5);
  } finally {
    await close();
  }
});

test('seedLearnerContent + allocateId: dialogue vượt qua mã d1..d30 của dialect_entry, seed không lặng lẽ bỏ khi trùng mã', async () => {
  const { db, schema, close } = await memDb();
  try {
    await seedFromBundled(db);
    await seedLearnerContent(db);
    // Dù bộ đếm dialogue bị tụt về 1 (DB cũ trước khi nạp nội dung người học), allocateId vẫn phải né d1..d30.
    await db.update(schema.contentIdSeq).set({ next: 1 }).where(eq(schema.contentIdSeq.kind, 'dialogue'));
    const first = await allocateId(db, 'dialogue');
    const second = await allocateId(db, 'dialogue');
    assert.equal(first, 'd31');
    assert.equal(second, 'd32');
    // Chạy lại seedLearnerContent khi mã khớp kind thì bỏ qua an toàn.
    assert.equal(await seedLearnerContent(db), 0);
  } finally {
    await close();
  }

  const conflict = await memDb();
  try {
    await conflict.db.insert(conflict.schema.contentEntries).values({
      id: 'd1', kind: 'dialogue', rev: 1, status: 'draft', origin: 'manual',
      doc: { id: 'd1', unit: 'u1', aiScenarioId: 'sc5', title: 'X', titleEn: 'X', start: 'n1', nodes: [], reviewed: false },
    });
    await assert.rejects(() => seedLearnerContent(conflict.db), /d1/);
  } finally {
    await conflict.close();
  }
});

test('seedLearnerContent trước seedFromBundled: dialogue seq vẫn vượt qua d1..d30', async () => {
  const { db, close } = await memDb();
  try {
    await seedLearnerContent(db);
    await seedFromBundled(db);
    assert.equal(await allocateId(db, 'dialogue'), 'd31');
  } finally {
    await close();
  }
});

test('seed âm thanh: chép tệp .wav của gói hiện có vào kho tệp, mỗi (văn bản, miền) một dòng', async () => {
  const { db, schema, close } = await memDb();
  const dir = mkdtempSync(join(tmpdir(), 'audio-'));
  const blobDir = mkdtempSync(join(tmpdir(), 'blob-'));
  try {
    const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(60, 7)]);
    const key = 'a'.repeat(64);
    mkdirSync(join(dir, 'packs'));
    writeFileSync(join(dir, `${key}.wav`), wav);
    const pack = (p) => JSON.stringify({ version: 1, pack: p, dialect: 'north', model: 'm', voice: 'v', items: { 'xin chào': key, 'thiếu tệp': 'b'.repeat(64) } });
    writeFileSync(join(dir, 'packs', 'u1-north.json'), pack('u1'));
    writeFileSync(join(dir, 'packs', 'u2-north.json'), pack('u2'));
    const blob = new FsBlobStore(blobDir);
    const r = await seedFromBundled(db, { blob, audioDir: dir });
    assert.equal(r.audio, 1);
    const [row] = await db.select().from(schema.contentAudio);
    assert.equal(row.sha256, createHash('sha256').update(wav).digest('hex'));
    assert.equal(row.status, 'approved');
    const got = await blob.get(row.blobKey);
    assert.equal(got.bytes, wav.length);
    for await (const _ of got.stream);
  } finally {
    await close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(blobDir, { recursive: true, force: true });
  }
});
