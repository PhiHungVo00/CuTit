import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { UnitPackSchema } from '@vietlearning/contracts/course';
import { schema } from '../dist/db/client.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { seedFromBundled, seedLearnerContent } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

async function importContext(t, env = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-import-'));
  const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
  const ctx = await makeAdminApp({ BLOB_DIR: directory, ...env }, {
    blob,
    // Quota admission fixture only; non-AI fixtures still have no provider.
    llm: env.CONTENT_AI_IMPORT_ENABLED === 'true' ? { name: 'fixture-admission', async generateJson() { assert.fail('admission must not call provider'); } } : null,
  });
  t.after(async () => {
    await ctx.close();
    await rm(directory, { recursive: true, force: true });
  });
  const db = await ctx.db();
  await seedFromBundled(db);
  async function staff(name, role) {
    await registerUser(ctx, name);
    await grant(ctx, name, role);
    return bearer((await enrollFully(ctx, name)).accessToken);
  }
  const reviewer = await staff('nhap.noi.dung', 'reviewer');
  const editor = await staff('nhap.bien.tap', 'editor');
  const support = await staff('nhap.ho.tro', 'support');
  function call(method, path, payload, headers = reviewer) {
    return ctx.app.inject({ method, url: '/admin/v1/content' + path, payload, headers });
  }
  function upload(data, headers = reviewer, filename = 'words.json') {
    const boundary = 'test-import-boundary';
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from('\uFEFF' + JSON.stringify(data));
    return call('POST', '/import', Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/json\r\n\r\n`),
      bytes, Buffer.from(`\r\n--${boundary}--\r\n`)
    ]), { ...headers, 'content-type': 'multipart/form-data; boundary=' + boundary });
  }
  async function preview(data, expiredLease = false, filename = 'words.json') {
    const uploadResponse = await upload(data, reviewer, filename);
    assert.equal(uploadResponse.statusCode, 202, uploadResponse.body);
    const { jobId } = uploadResponse.json();
    const queued = await call('GET', '/import/' + jobId);
    assert.equal(queued.json().status, 'queued');
    if (expiredLease) {
      await db.update(schema.contentJobs).set({
        status: 'running', lockedBy: 'worker-stopped', lockedUntil: new Date(ctx.clock().getTime() - 1),
      }).where(eq(schema.contentJobs.id, jobId));
    }
    const { runNextImport } = await import('../dist/jobs/contentJobs.js');
    await Promise.all([runNextImport(db, blob, ctx.clock), runNextImport(db, blob, ctx.clock)]);
    const ready = await call('GET', '/import/' + jobId);
    assert.equal(ready.statusCode, 200, ready.body);
    const key = `content/import/${jobId}.${filename.split('.').at(-1)}`;
    const { images, audio } = ready.json().result ?? {};
    assert.equal(await blob.exists(key), filename.endsWith('.zip') && Boolean(images?.length || audio?.length));
    return { path: '/import/' + jobId, key, blob, ...ready.json() };
  }
  return { call, upload, preview, db, reviewer, editor, support, directory, blob, clock: ctx.clock };
}

test('Nhập tệp chặn vượt trần kho trước khi ghi và giới hạn hàng chờ cùng người', async (t) => {
  const { upload, reviewer, editor, blob, db } = await importContext(t, { CONTENT_BLOB_CAP_MB: '1' });
  const oversized = await upload(Buffer.alloc(1024 ** 2 + 1), reviewer, 'large.zip');
  assert.equal(oversized.statusCode, 507, oversized.body);
  assert.equal(await blob.totalBytes('content/import/'), 0);
  const responses = await Promise.all(Array.from({ length: 6 }, () => upload([])));
  assert.deepEqual(responses.map((res) => res.statusCode).sort(), [202, 202, 202, 202, 202, 429]);
  assert.equal(responses.find((res) => res.statusCode === 429).json().error, 'import_queue_full');
});

test('Hạn mức nhập AI dùng chung giữa các định dạng AI, theo từng người và tính trong 24 giờ', async (t) => {
  const { upload, db, reviewer, editor, directory, blob, clock } = await importContext(t, {
    CONTENT_AI_IMPORT_ENABLED: 'true', CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY: '1',
  });
  const first = await upload([], editor, 'first.docx');
  assert.equal(first.statusCode, 202, first.body);
  const denied = await upload([], editor, 'next.pdf');
  assert.equal(denied.statusCode, 429, denied.body);
  assert.deepEqual(denied.json(), { error: 'ai_import_quota' });
  assert.deepEqual(await readdir(join(directory, 'content', 'import')), [`${first.json().jobId}.docx`]);
  assert.equal((await upload([], reviewer, 'other.txt')).statusCode, 202);
  for (const format of ['json', 'csv', 'xlsx', 'zip']) {
    assert.equal((await upload([], editor, `ordinary.${format}`)).statusCode, 202);
  }

  const jobs = schema.contentJobs;
  await db.update(jobs).set({ createdAt: new Date(clock().getTime() - 24 * 60 * 60_000) })
    .where(eq(jobs.id, first.json().jobId));
  // Giải phóng các ô đang chờ đã dùng trong phần trên để cô lập hạn mức AI.
  await db.update(jobs).set({ status: 'failed' });
  const requests = await Promise.all([upload([], editor, 'next.pdf'), upload([], editor, 'concurrent.txt')]);
  assert.deepEqual(requests.map((res) => res.statusCode).sort(), [202, 429], requests.map((res) => res.body).join('\n'));
  assert.deepEqual(requests.find((res) => res.statusCode === 429).json(), { error: 'ai_import_quota' });
  const rows = await db.select().from(jobs);
  assert.equal(rows.length, 7);
  assert.deepEqual((await readdir(join(directory, 'content', 'import'))).sort(),
    rows.map(({ id, payload }) => `${id}.${payload.format}`).sort());
});

test('Hạn mức nhập AI mặc định là 20, chấp nhận 0 và chỉ nhận số nguyên không âm', async () => {
  const { loadConfig } = await import('../dist/config.js');
  assert.equal(loadConfig({ NODE_ENV: 'test' }).CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY, 20);
  assert.equal(loadConfig({ NODE_ENV: 'test', CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY: '0' }).CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY, 0);
  for (const value of ['-1', '1.5']) {
    assert.throws(() => loadConfig({ NODE_ENV: 'test', CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY: value }));
  }
});

test('import JSON: phân quyền, xem trước theo dòng, nhận vào nháp và xuất unit', async (t) => {
  const { call, upload, preview, db, reviewer, editor, support } = await importContext(t);
  assert.equal((await upload([], support)).statusCode, 403);
  assert.equal((await upload([], reviewer, 'words.rtf')).statusCode, 415);
  const unit = await call('GET', '/export?unit=u1&state=approved', undefined, editor);
  assert.equal(unit.statusCode, 200, unit.body);
  assert.equal(UnitPackSchema.parse(unit.json()).unit.id, 'u1');
  const roundTrip = await preview(unit.json(), true);
  assert.equal(roundTrip.status, 'ready');
  assert.deepEqual(roundTrip.result.added, []);
  assert.deepEqual(roundTrip.result.changed, []);
  assert.deepEqual(roundTrip.result.errors, []);

  const initial = await db.select().from(schema.contentEntries);
  const currentWord = initial.find((entry) => entry.kind === 'word' && entry.status === 'approved');
  assert.ok(currentWord);
  const data = [
    { kind: 'word', doc: { vi: '  ca\u0300  ', en: ' eggplant ', reviewed: true, image: 'new:2' } },
    { kind: 'media', doc: { kind: 'image', source: 'other', license: 'CC0', credit: 'Test', altVi: 'Cà', altEn: 'Eggplant' } },
    { kind: 'word', doc: { en: 'missing Vietnamese' } },
    { kind: 'word', doc: { id: currentWord.id, en: 'edited translation' } },
    { kind: 'word', doc: { vi: ' new:2 ', en: 'literal text' } }
  ];
  const job = await preview(data);
  assert.equal(job.status, 'ready');
  assert.deepEqual(job.result.errors.map(({ row, column }) => [row, column]), [[3, 'vi']]);
  assert.equal(job.result.added[0].doc.vi, 'cà');
  assert.equal(job.result.changed[0].before.en, currentWord.doc.en);
  assert.equal(job.result.changed[0].after.en, 'edited translation');
  assert.equal((await db.select().from(schema.contentEntries)).length, initial.length);
  assert.equal((await call('GET', job.path, undefined, editor)).statusCode, 404);
  assert.equal((await call('POST', job.path + '/accept', { rows: [1] })).statusCode, 422);
  assert.equal((await call('POST', job.path + '/accept', { rows: [3] })).statusCode, 422);
  assert.equal((await db.select().from(schema.contentEntries)).length, initial.length);

  const requests = await Promise.all([1, 2].map(() => call('POST', job.path + '/accept', { rows: [1, 2, 4, 5] })));
  assert.deepEqual(requests.map((res) => res.statusCode).sort(), [200, 409], requests.map((res) => res.body).join('\n'));
  const drafts = await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, 'import:json'));
  assert.equal(drafts.length, 4);
  assert.ok(drafts.every((draft) => draft.status === 'draft' && draft.doc.reviewed === false));
  const eggplant = drafts.find((draft) => draft.doc.vi === 'cà');
  assert.match(eggplant.id, /^w\d+$/);
  assert.equal(eggplant.doc.image, drafts.find((draft) => draft.kind === 'media').id);
  assert.ok(drafts.some((draft) => draft.doc.vi === 'new:2'));
  assert.equal((await db.select().from(schema.contentReleases)).length, 0);
  const audit = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.import.accept'));
  assert.equal(audit.length, 1);

  const current = await call('GET', '/export?unit=all&state=current');
  assert.equal(current.statusCode, 200, current.body);
  assert.ok(current.json().words.some((word) => word.id === eggplant.id));
  const identical = await preview(current.json());
  assert.deepEqual(identical.result.added, []);
  assert.deepEqual(identical.result.changed, []);
  assert.deepEqual(identical.result.errors, []);

  const invalid = await preview(Buffer.from([0xff]));
  assert.equal(invalid.status, 'failed');
  assert.equal(invalid.error, 'invalid_utf8');
  const missing = await preview([{ kind: 'word', doc: { vi: 'cà', en: 'eggplant', image: 'new:2' } }]);
  assert.deepEqual(missing.result.errors.map(({ row, column, ref }) => [row, column, ref]), [[1, 'image', 'new:2']]);

  const stale = await preview([data[4], { kind: 'word', doc: { id: eggplant.id, en: 'aubergine' } }]);
  await db.update(schema.contentEntries).set({ doc: { ...eggplant.doc, en: 'purple eggplant' } })
    .where(eq(schema.contentEntries.id, eggplant.id));
  const conflict = await call('POST', stale.path + '/accept', { rows: [1, 2] });
  assert.equal(conflict.statusCode, 409);
  assert.deepEqual(conflict.json(), { error: 'stale', row: 2 });
  assert.equal((await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, 'import:json'))).length, 4);
  const tooMany = await preview(Array.from({ length: 1001 }, () => data[4]));
  assert.equal(tooMany.status, 'failed');
  assert.equal(tooMany.error, 'too_many_rows');
});

const fixture = (name) => readFile(new URL('./fixtures/import/' + name, import.meta.url));

test('nhập CSV, XLSX và tải tệp mẫu', async (t) => {
  const { call, preview, db, support } = await importContext(t);
  for (const [format, count] of [['csv', 1], ['xlsx', 2]]) {
    const name = `words.${format}`;
    const job = await preview(await fixture(name), false, name);
    assert.equal(job.status, 'ready', job.error);
    assert.equal(job.result.added.length, count);
    assert.equal(job.result.added[0].doc.vi, 'cà');
    if (format === 'xlsx') assert.deepEqual(job.result.errors.map(({ row, column }) => [row, column]), [[3, 'vi']]);
    const accepted = await call('POST', job.path + '/accept', { rows: job.result.added.map(({ row }) => row) });
    assert.equal(accepted.statusCode, 200, accepted.body);
    const rows = await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, `import:${format}`));
    assert.equal(rows.length, count);
    assert.ok(rows.every(({ status, doc }) => status === 'draft' && doc.reviewed === false));
  }
  for (const kind of ['word', 'sentence']) {
    for (const format of ['xlsx', 'csv']) {
      const name = `${kind}.${format}`;
      const template = await call('GET', '/import/template/' + name);
      assert.equal(template.statusCode, 200, template.body);
      assert.match(template.headers['content-disposition'], /attachment/);
      const job = await preview(template.rawPayload, false, name);
      assert.equal(job.status, 'ready');
      assert.equal(job.result.added[0].kind, kind);
      assert.deepEqual(job.result.errors, []);
      if (kind === 'word' && format === 'xlsx') {
        const accepted = await call('POST', job.path + '/accept', { rows: [1] });
        assert.equal(accepted.statusCode, 200, accepted.body);
        assert.match(accepted.json().drafts[0], /^w\d+$/);
      }
    }
  }
  assert.equal((await call('GET', '/import/template/word.csv', undefined, support)).statusCode, 403);
});

test('nhập dialogue mới sau khi seed nội dung người học cấp mã vượt qua d1..d30', async (t) => {
  const { call, preview, db } = await importContext(t);
  await seedLearnerContent(db);
  const job = await preview([{
    kind: 'dialogue',
    doc: {
      unit: 'u1',
      aiScenarioId: 'sc5',
      title: 'Hội thoại nhập',
      titleEn: 'Imported dialogue',
      start: 'n1',
      nodes: [{
        id: 'n1',
        cutit: 'Chào bạn!',
        cutitEn: 'Hello!',
        options: [
          { text: 'Chào ạ', textEn: 'Hi', next: 'end-ok' },
          { text: 'Không', textEn: 'No', next: 'end-retry' },
        ],
      }],
    },
  }]);
  assert.equal(job.status, 'ready', job.error);
  assert.deepEqual(job.result.errors, []);
  const saved = await call('POST', job.path + '/accept', { rows: [1] });
  assert.equal(saved.statusCode, 200, saved.body);
  const id = saved.json().drafts[0];
  assert.match(id, /^d\d+$/);
  assert.ok(Number(id.slice(1)) > 30, `expected > d30, got ${id}`);
  const [d1] = await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.id, 'd1'));
  assert.equal(d1.kind, 'dialect_entry');
});

test('nhập ZIP có tranh và WAV, chỉ lưu khi chấp nhận', async (t) => {
  const { call, preview, db } = await importContext(t);
  const denied = await preview(await fixture('unsafe.zip'), false, 'unsafe.zip');
  assert.equal(denied.status, 'failed');
  assert.equal(denied.error, 'zip_unsafe_path');
  const packaged = await preview(await fixture('assets.zip'), false, 'assets.zip');
  assert.equal(packaged.status, 'ready');
  assert.deepEqual(packaged.result.errors, []);
  assert.deepEqual(packaged.result.images, [2]);
  assert.deepEqual(packaged.result.audio, [{ row: 1, text: 'cà' }]);
  assert.equal((await db.select().from(schema.contentAudio)).length, 0);
  assert.equal((await call('POST', packaged.path + '/accept', { rows: [1] })).statusCode, 422);
  assert.equal((await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, 'import:zip'))).length, 0);
  const saved = await call('POST', packaged.path + '/accept', { rows: [1, 2] });
  assert.equal(saved.statusCode, 200, saved.body);
  const entries = await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, 'import:zip'));
  const media = entries.find(({ kind }) => kind === 'media');
  const syllable = entries.find(({ kind }) => kind === 'syllable');
  assert.equal(media.status, 'approved');
  assert.equal(media.doc.reviewed, true);
  assert.equal(await packaged.blob.exists('content/media/' + media.doc.file), true);
  assert.equal(syllable.status, 'draft');
  assert.equal(syllable.doc.image, media.id);
  assert.equal(syllable.doc.reviewed, false);
  const [wav] = await db.select().from(schema.contentAudio);
  assert.equal(wav.status, 'in_review');
  assert.equal(wav.text, 'cà');
  assert.equal(await packaged.blob.exists(wav.blobKey), true);
  assert.equal(await packaged.blob.exists(packaged.key), false);
  assert.equal((await db.select().from(schema.contentReleases)).length, 0);
});
