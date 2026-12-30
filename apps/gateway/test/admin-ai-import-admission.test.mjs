import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { bearer, createAdmin, enrollFully, makeAdminApp } from './admin-helpers.mjs';

async function context(t, { llm = null, env = {} } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-ai-admission-'));
  const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
  const puts = [];
  const realPut = blob.put.bind(blob);
  blob.put = async (key, ...args) => {
    puts.push(key);
    return realPut(key, ...args);
  };
  const ctx = await makeAdminApp(
    { CONTENT_AI_IMPORT_ENABLED: 'true', CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY: '1', BLOB_DIR: directory, ...env },
    { blob, llm, vision: null, stt: null, sttConsent4: null, tts: null, identity: null },
  );
  t.after(async () => {
    try { await ctx.close(); } finally { await rm(directory, { recursive: true, force: true }); }
  });
  const ownerId = (await createAdmin(ctx, 'nhap.owner', 'owner')).userId;
  const owner = (await enrollFully(ctx, 'nhap.owner')).accessToken;
  await createAdmin(ctx, 'nhap.editor', 'editor');
  const editor = (await enrollFully(ctx, 'nhap.editor')).accessToken;
  const db = await ctx.db();
  const importAudits = async () => (await db.select().from(schema.adminAuditLog))
    .filter(({ action }) => ['content.import.queue', 'content.import.retry'].includes(action));
  function upload(url, token, filename, text = '[]') {
    const boundary = 'test-admission-boundary';
    return ctx.app.inject({
      method: 'POST', url,
      headers: { ...(token ? bearer(token) : {}), 'content-type': 'multipart/form-data; boundary=' + boundary },
      payload: Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
        Buffer.from(text), Buffer.from(`\r\n--${boundary}--\r\n`)
      ]),
    });
  }
  return {
    ctx, db, blob, puts, owner, ownerId, editor, importAudits,
    upload: (token, name, text) => upload('/admin/v1/content/import', token, name, text),
    retry: (id, token, name) => upload(`/admin/v1/jobs/${id}/retry`, token, name),
    settings: () => ctx.app.inject({ url: '/admin/v1/settings', headers: bearer(owner) }),
    update: (patch) => ctx.app.inject({ method: 'PUT', url: '/admin/v1/settings', headers: bearer(owner), payload: patch }),
  };
}

test('không nguồn AI nhập: từ chối ngay docx/pdf/txt, không giữ tệp, việc nền, quota hoặc audit; JSON/CSV vẫn nhận', async (t) => {
  const c = await context(t);
  const settings = await c.settings();
  assert.equal(settings.statusCode, 200);
  assert.equal(settings.json().effective.aiImport, true);
  assert.equal(settings.json().providers.aiImportConfigured, false);
  const denied = [];
  for (const filename of ['lesson.docx', 'lesson.pdf', 'lesson.txt']) {
    const response = await c.upload(c.editor, filename);
    denied.push({ status: response.statusCode, error: response.json().error ?? null });
  }
  const observed = {
    denied, jobs: (await c.db.select().from(schema.contentJobs)).length,
    bytes: await c.blob.totalBytes('content/import/'), puts: c.puts.length,
    audits: (await c.importAudits()).length,
  };
  assert.deepEqual(observed, {
    denied: Array.from({ length: 3 }, () => ({ status: 503, error: 'ai_unavailable' })),
    jobs: 0, bytes: 0, puts: 0, audits: 0,
  });
  for (const format of ['json', 'csv']) {
    const queued = await c.upload(c.editor, 'lesson.' + format);
    assert.equal(queued.statusCode, 202, queued.body);
  }
  assert.equal(c.puts.length, 2);
  assert.equal((await c.db.select().from(schema.contentJobs)).length, 2);
  assert.equal((await c.importAudits()).length, 2);
});

test('không nguồn AI nhập: owner không thể chạy lại việc AI, không sửa bản gốc, tệp, quota hay audit; JSON vẫn chạy lại', async (t) => {
  const c = await context(t);
  const [failed, ordinary] = await c.db.insert(schema.contentJobs).values(['txt', 'json'].map(format => ({
    kind: 'import', status: 'failed', payload: { format }, error: 'read_failed',
    createdBy: c.ownerId, createdAt: new Date(c.ctx.clock().getTime() - 25 * 60 * 60_000),
  }))).returning();
  const deniedEditor = await c.retry(failed.id, c.editor, 'lesson.txt');
  assert.equal(deniedEditor.statusCode, 403);
  const response = await c.retry(failed.id, c.owner, 'lesson.txt');
  const [original] = await c.db.select().from(schema.contentJobs).where(eq(schema.contentJobs.id, failed.id));
  const observed = {
    status: response.statusCode, error: response.json().error ?? null,
    originalPayload: original.payload, originalStatus: original.status,
    jobs: (await c.db.select().from(schema.contentJobs)).length,
    bytes: await c.blob.totalBytes('content/import/'), puts: c.puts.length,
    audits: (await c.importAudits()).length,
  };
  assert.deepEqual(observed, {
    status: 503, error: 'ai_unavailable', originalPayload: failed.payload, originalStatus: 'failed',
    jobs: 2, bytes: 0, puts: 0, audits: 0,
  });
  const retry = await c.retry(ordinary.id, c.owner, 'lesson.json');
  assert.equal(retry.statusCode, 202, retry.body);
  assert.equal((await c.db.select().from(schema.contentJobs)).length, 3);
  assert.equal(c.puts.length, 1);
  assert.equal((await c.importAudits()).length, 1);
});

test('nguồn AI thật sự đã dựng là đủ nhận việc, không gọi provider lúc nhận; tắt công tắc vẫn chặn và quota giữ nguyên', async (t) => {
  // Fixture chỉ chứng minh dependency đã dựng. Nếu admission gọi provider, test phải đỏ.
  let calls = 0;
  const llm = { name: 'test-admission-only', async generateJson() { calls++; throw new Error('admission must not call provider'); } };
  const c = await context(t, { llm });
  assert.equal((await c.settings()).json().providers.aiImportConfigured, true);
  const [failed] = await c.db.insert(schema.contentJobs).values({
    kind: 'import', status: 'failed', payload: { format: 'txt' }, error: 'read_failed',
    createdBy: c.ownerId, createdAt: new Date(c.ctx.clock().getTime() - 25 * 60 * 60_000),
  }).returning();

  assert.equal((await c.update({ aiImport: false })).statusCode, 200);
  const disabled = await c.upload(c.editor, 'lesson.txt');
  assert.equal(disabled.statusCode, 503);
  assert.equal(disabled.json().error, 'ai_import_disabled');
  const deniedRetry = await c.retry(failed.id, c.owner, 'lesson.txt');
  assert.equal(deniedRetry.statusCode, 503);
  assert.equal(deniedRetry.json().error, 'ai_import_disabled');
  assert.equal(c.puts.length, 0);
  assert.equal((await c.importAudits()).length, 0);
  assert.equal((await c.update({ aiImport: null })).statusCode, 200);

  const first = await c.upload(c.editor, 'lesson.txt');
  assert.equal(first.statusCode, 202, first.body);
  const quota = await c.upload(c.editor, 'lesson.pdf');
  assert.equal(quota.statusCode, 429, quota.body);
  assert.equal(quota.json().error, 'ai_import_quota');
  const retry = await c.retry(failed.id, c.owner, 'lesson.txt');
  assert.equal(retry.statusCode, 202, retry.body);
  const repeated = await c.retry(failed.id, c.owner, 'lesson.txt');
  assert.equal(repeated.statusCode, 409, repeated.body);
  assert.equal((await c.db.select().from(schema.contentJobs)).length, 3);
  assert.equal(c.puts.length, 2);
  assert.equal((await c.importAudits()).length, 2);
  assert.equal(calls, 0);
});
