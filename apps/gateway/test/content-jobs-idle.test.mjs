import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import * as contentJobs from '../dist/jobs/contentJobs.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const log = { warn() {}, info() {}, error() {} };

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-jobs-idle-'));
  const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
  const ctx = await makeAdminApp({ BLOB_DIR: directory }, { blob });
  t.after(async () => {
    await ctx.close();
    await rm(directory, { recursive: true, force: true });
  });
  const db = await ctx.db();
  await registerUser(ctx, 'nhap.noi.dung');
  await grant(ctx, 'nhap.noi.dung', 'reviewer');
  const headers = bearer((await enrollFully(ctx, 'nhap.noi.dung')).accessToken);
  /** Đếm số lần worker chạm DB; failNext = số lần get() kế tiếp sẽ ném lỗi */
  const counter = { calls: 0, failNext: 0 };
  const counted = {
    get: async () => {
      counter.calls += 1;
      if (counter.failNext > 0) { counter.failNext -= 1; throw new Error('db down'); }
      return ctx.dbp.get();
    },
  };
  const jobs = contentJobs.createContentJobs({ db: counted, blob, clock: ctx.clock, log, llm: null });
  async function upload() {
    const boundary = 'test-idle-boundary';
    const res = await ctx.app.inject({
      method: 'POST', url: '/admin/v1/content/import',
      headers: { ...headers, 'content-type': 'multipart/form-data; boundary=' + boundary },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="words.json"\r\nContent-Type: application/json\r\n\r\n[]\r\n--${boundary}--\r\n`,
    });
    assert.equal(res.statusCode, 202, res.body);
    return res.json().jobId;
  }
  const row = async (id) => (await db.select().from(schema.contentJobs).where(eq(schema.contentJobs.id, id)))[0];
  return { ctx, db, blob, jobs, counter, upload, row, headers };
}

const done = ['ready', 'failed'];
const dayMs = 24 * 60 * 60_000;
const fixture = (name) => readFile(new URL('./fixtures/import/' + name, import.meta.url));

async function preview({ ctx, db, blob, headers, row }, filename, bytes) {
  const boundary = 'test-idle-preview-boundary';
  const url = '/admin/v1/content/import';
  const res = await ctx.app.inject({
    method: 'POST', url,
    headers: { ...headers, 'content-type': 'multipart/form-data; boundary=' + boundary },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
  assert.equal(res.statusCode, 202, res.body);
  const { jobId } = res.json();
  await contentJobs.runNextImport(db, blob, ctx.clock, log, null);
  const job = await row(jobId);
  assert.equal(job.status, 'ready', job.error);
  return { job, url: url + '/' + jobId };
}

async function zipPreview(env) {
  await seedFromBundled(env.db);
  const { job, url } = await preview(env, 'assets.zip', await fixture('assets.zip'));
  const key = `content/import/${job.id}.zip`;
  assert.equal(await env.blob.exists(key), true);
  return { id: job.id, url, key };
}

async function setPreviewAge({ ctx, db }, id, age) {
  // Giữ đồng hồ đăng nhập để mã truy cập còn hạn.
  const updatedAt = new Date(ctx.clock().getTime() - age);
  await db.update(schema.contentJobs).set({ updatedAt }).where(eq(schema.contentJobs.id, id));
}

test('Worker rảnh chỉ chạm DB một lần', async (t) => {
  const { jobs, counter } = await setup(t);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(counter.calls, 1);
  assert.equal(await jobs.runIfNeeded(), false);
  assert.equal(await jobs.runIfNeeded(), false);
  assert.equal(counter.calls, 1);
});

test('Tải tệp lên đánh thức worker', async (t) => {
  const { ctx, upload, row } = await setup(t);
  const jobs = ctx.app.contentJobs;
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
  const id = await upload();
  assert.equal((await row(id)).status, 'queued');
  assert.equal(await jobs.runIfNeeded(), true);
  assert.ok(done.includes((await row(id)).status));
  assert.equal(await jobs.runIfNeeded(), false);
});

test('Đánh thức giữa lượt quét giữ thêm một lượt', async (t) => {
  const { jobs, counter } = await setup(t);
  const pending = jobs.runIfNeeded();
  jobs.wake();
  assert.equal(await pending, true);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
  assert.equal(counter.calls, 2);
});

test('Worker chờ job hết lease rồi xử lý', async (t) => {
  const { ctx, db, jobs, upload, row } = await setup(t);
  const id = await upload();
  const lockedBy = randomUUID();
  await db.update(schema.contentJobs).set({
    status: 'running', lockedBy, lockedUntil: new Date(ctx.clock().getTime() + 60_000),
  }).where(eq(schema.contentJobs.id, id));
  for (let i = 0; i < 2; i++) {
    assert.equal(await jobs.runIfNeeded(), true);
    const job = await row(id);
    assert.equal(job.status, 'running');
    assert.equal(job.lockedBy, lockedBy);
  }
  ctx.advance(60_001);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.ok(done.includes((await row(id)).status));
  assert.equal(await jobs.runIfNeeded(), false);
});

test('Lỗi DB giữ worker thức để thử lại', async (t) => {
  const { jobs, counter } = await setup(t);
  counter.failNext = 1;
  await assert.rejects(jobs.runIfNeeded(), /db down/);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
  assert.equal(counter.calls, 2);
});

test('Timer chạy mỗi hai giây và dừng theo yêu cầu', async (t) => {
  const { jobs, counter } = await setup(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const stop = jobs.start();
  const nextTick = () => new Promise((resolve) => setImmediate(resolve));
  let calls;
  try {
    t.mock.timers.tick(2_000);
    await nextTick();
    assert.equal(counter.calls, 1);
    let idle = false;
    for (let i = 0; i < 200 && !idle; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      idle = (await jobs.runIfNeeded()) === false;
    }
    assert.equal(idle, true);
    calls = counter.calls;
    for (let i = 0; i < 10; i++) {
      t.mock.timers.tick(2_000);
      await nextTick();
    }
    assert.equal(counter.calls, calls);
    jobs.wake();
  } finally {
    await stop();
  }
  t.mock.timers.tick(2_000);
  await nextTick();
  assert.equal(counter.calls, calls);
});

test('Dọn ZIP quá hạn, xóa blob và đánh thức worker', async (t) => {
  const env = await setup(t);
  const { ctx, jobs, blob, row } = env;
  const { id, key } = await zipPreview(env);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
  ctx.advance(dayMs + 1);
  await jobs.purgeZips();
  const job = await row(id);
  assert.equal(job.status, 'failed');
  assert.equal(job.error, 'import_expired');
  assert.equal(await blob.exists(key), false);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
});

test('GET báo ZIP hết hạn và xóa blob', async (t) => {
  const env = await setup(t);
  const { ctx, blob, headers } = env;
  const { id, url, key } = await zipPreview(env);
  await setPreviewAge(env, id, dayMs + 1);
  const res = await ctx.app.inject({ method: 'GET', url, headers });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().status, 'failed');
  assert.equal(res.json().error, 'import_expired');
  assert.equal(await blob.exists(key), false);
});

test('Từ chối nhận ZIP hết hạn và xóa blob', async (t) => {
  const env = await setup(t);
  const { ctx, db, blob, headers } = env;
  const { id, url, key } = await zipPreview(env);
  await setPreviewAge(env, id, dayMs + 1);
  const res = await ctx.app.inject({ method: 'POST', url: url + '/accept', headers, payload: { rows: [1, 2] } });
  assert.equal(res.statusCode, 409, res.body);
  assert.deepEqual(res.json(), { error: 'bad_state' });
  const drafts = await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, 'import:zip'));
  assert.equal(drafts.length, 0);
  assert.equal(await blob.exists(key), false);
});

test('ZIP chưa hết hạn vẫn xem và nhận được', async (t) => {
  const env = await setup(t);
  const { ctx, jobs, blob, headers } = env;
  const { id, url, key } = await zipPreview(env);
  await setPreviewAge(env, id, dayMs - 1);
  await jobs.purgeZips();
  assert.equal(await blob.exists(key), true);
  const ready = await ctx.app.inject({ method: 'GET', url, headers });
  assert.equal(ready.statusCode, 200, ready.body);
  assert.equal(ready.json().status, 'ready');
  const accepted = await ctx.app.inject({ method: 'POST', url: url + '/accept', headers, payload: { rows: [1, 2] } });
  assert.equal(accepted.statusCode, 200, accepted.body);
});

test('Dọn ZIP giữ nguyên bản xem trước JSON và CSV quá 24 giờ', async (t) => {
  const env = await setup(t);
  const { ctx, db, jobs, row } = env;
  await seedFromBundled(db);
  const words = Buffer.from(JSON.stringify([{ kind: 'word', doc: { vi: 'cà', en: 'eggplant' } }]));
  const { job: json } = await preview(env, 'words.json', words);
  const { job: csv } = await preview(env, 'words.csv', await fixture('words.csv'));
  ctx.advance(dayMs + 1);
  await jobs.purgeZips();
  assert.deepEqual(await row(json.id), json);
  assert.deepEqual(await row(csv.id), csv);
});

test('Dọn ZIP gặp lỗi DB vẫn đánh thức worker', async (t) => {
  const { jobs, counter } = await setup(t);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
  counter.failNext = 1;
  await assert.doesNotReject(() => jobs.purgeZips());
  assert.equal(counter.calls, 2);
  assert.equal(counter.failNext, 0);
  assert.equal(await jobs.runIfNeeded(), true);
  assert.equal(await jobs.runIfNeeded(), false);
  assert.equal(counter.calls, 3);
});
