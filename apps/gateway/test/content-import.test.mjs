import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { UnitPackSchema } from '@vietlearning/contracts/course';
import { schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

test('import JSON: phân quyền, xem trước theo dòng, nhận vào nháp và xuất unit', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-import-'));
  const ctx = await makeAdminApp({ BLOB_DIR: directory });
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
  async function preview(data, expiredLease = false) {
    const uploadResponse = await upload(data);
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
    const { createBlobStore } = await import('../dist/services/blob/index.js');
    const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
    await Promise.all([runNextImport(db, blob, ctx.clock), runNextImport(db, blob, ctx.clock)]);
    const ready = await call('GET', '/import/' + jobId);
    assert.equal(ready.statusCode, 200, ready.body);
    assert.equal(await blob.exists(`content/import/${jobId}.json`), false);
    return { path: '/import/' + jobId, ...ready.json() };
  }

  assert.equal((await upload([], support)).statusCode, 403);
  assert.equal((await upload([], reviewer, 'words.xlsx')).statusCode, 415);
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
