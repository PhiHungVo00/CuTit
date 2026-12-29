import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { CONTENT_LIMITS } from '../dist/services/content/limits.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, makeStaff, registerUser } from './admin-helpers.mjs';

const LOCK_OP_TIMEOUT_MS = 3_000;
const UPLOAD_FINISH_TIMEOUT_MS = 5_000;
const PUT_WAIT_TIMEOUT_MS = 1_000;
const CLEANUP_TIMEOUT_MS = 3_000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} (timeout ${ms}ms)`)), ms);
    timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function writeChunk(req, chunk) {
  return new Promise((resolve, reject) => {
    if (req.destroyed) return reject(new Error('request destroyed before chunk was written'));
    req.write(chunk, (err) => (err ? reject(err) : resolve()));
  });
}

async function waitForPutOrDelay(promise, ms) {
  const controller = new AbortController();
  try {
    await Promise.race([
      promise,
      delay(ms, undefined, { signal: controller.signal }).catch(() => undefined),
    ]);
  } finally {
    controller.abort();
  }
}

async function listDir(path) {
  try {
    return await readdir(path);
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
}

async function importContext(t, env = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-import-slow-'));
  const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
  const putEvents = [];
  let resolveFirstPut;
  const firstPutStarted = new Promise((resolve) => { resolveFirstPut = resolve; });
  const origPut = blob.put.bind(blob);
  t.mock.method(blob, 'put', async (key, src, opts) => {
    let settle;
    const settled = new Promise((resolve) => { settle = resolve; });
    if (key.startsWith('content/import/')) {
      putEvents.push({ key, settled });
      if (putEvents.length === 1) resolveFirstPut(key);
    }
    try {
      return await origPut(key, src, opts);
    } finally {
      settle();
    }
  });

  const ctx = await makeAdminApp({ BLOB_DIR: directory, ...env }, { blob });
  const agent = new http.Agent({ keepAlive: false });
  const openRequests = new Set();
  const pendingWaiters = new Set();
  let closed = false;
  let port;

  async function closeAll() {
    if (closed) return;
    closed = true;
    for (const req of openRequests) {
      if (!req.destroyed) req.destroy();
    }
    await withTimeout(Promise.allSettled([...pendingWaiters]), CLEANUP_TIMEOUT_MS, 'pending requests cleanup').catch(() => undefined);
    await withTimeout(Promise.allSettled(putEvents.map((e) => e.settled)), CLEANUP_TIMEOUT_MS, 'blob.put cleanup').catch(() => undefined);
    agent.destroy();
    try {
      await ctx.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  try {
    await ctx.app.contentReady;
    const db = await ctx.db();
    await seedFromBundled(db);
    await registerUser(ctx, 'nhap.cham');
    await grant(ctx, 'nhap.cham', 'reviewer');
    const reviewer = bearer((await enrollFully(ctx, 'nhap.cham')).accessToken);
    const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    port = Number(new URL(address).port);

    function startSlowUpload({ headers = reviewer, path = '/admin/v1/content/import', filename = 'words.json', headBody, tailBody }) {
      const boundary = 'cutit-slow-import-boundary';
      const head = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
          `Content-Type: application/json\r\n\r\n`
        ),
        headBody,
      ]);
      const tail = Buffer.concat([tailBody, Buffer.from(`\r\n--${boundary}--\r\n`)]);

      let resolveClosed;
      const reqClosed = new Promise((resolve) => { resolveClosed = resolve; });
      let resolveRes;
      let rejectRes;
      const response = new Promise((resolve, reject) => {
        resolveRes = resolve;
        rejectRes = reject;
      });
      // Tránh unhandledRejection khi req bị hủy trong ca ngắt giữa chừng hoặc trong finally.
      response.catch(() => undefined);

      const req = http.request({
        host: '127.0.0.1',
        port,
        method: 'POST',
        path,
        agent,
        headers: {
          ...headers,
          'content-type': `multipart/form-data; boundary=${boundary}`,
          'content-length': String(head.length + tail.length),
          connection: 'close',
        },
      }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('error', rejectRes);
        res.on('close', () => {
          if (!res.complete) rejectRes(new Error('POST /admin/v1/content/import response closed early'));
        });
        res.on('end', () => {
          resolveRes({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      });

      openRequests.add(req);
      pendingWaiters.add(reqClosed);
      pendingWaiters.add(response);
      req.on('error', rejectRes);
      req.once('close', () => {
        openRequests.delete(req);
        resolveClosed();
      });

      return {
        req,
        closed: reqClosed,
        response,
        async sendHead() {
          req.flushHeaders();
          await writeChunk(req, head);
        },
        async finish() {
          await writeChunk(req, tail);
          req.end();
          return withTimeout(response, UPLOAD_FINISH_TIMEOUT_MS, 'POST /admin/v1/content/import did not finish');
        },
      };
    }

    function httpRequest({ method, path, headers = reviewer, timeoutMs = LOCK_OP_TIMEOUT_MS }) {
      return new Promise((resolve, reject) => {
        let settled = false;
        let req;
        const done = (fn, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          fn(value);
        };
        const timer = setTimeout(() => {
          const err = new Error(`${method} ${path} timed out after ${timeoutMs}ms (content storage lock may be held)`);
          req?.destroy(err);
          done(reject, err);
        }, timeoutMs);
        timer.unref();

        req = http.request({
          host: '127.0.0.1',
          port,
          method,
          path,
          agent,
          headers: { ...headers, connection: 'close' },
        }, (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('error', (err) => done(reject, err));
          res.on('close', () => {
            if (!res.complete) done(reject, new Error(`${method} ${path} response closed early`));
          });
          res.on('end', () => {
            done(resolve, {
              statusCode: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        });
        openRequests.add(req);
        req.on('error', (err) => done(reject, err));
        req.once('close', () => openRequests.delete(req));
        req.end();
      });
    }

    async function setupOwner() {
      const staff = await makeStaff(ctx, 'chu.nhap.cham');
      const headers = bearer((await enrollFully(ctx, 'chu.nhap.cham')).accessToken);
      return { userId: staff.userId, headers };
    }
    return { app: ctx.app, db, blob, directory, reviewer, putEvents, firstPutStarted, startSlowUpload, httpRequest, closeAll, setupOwner };
  } catch (err) {
    await closeAll();
    throw err;
  }
}

test('tải tệp nhập chậm không giữ khóa kho nội dung khi phát hành', async (t) => {
  const ctx = await importContext(t);
  let slow;
  try {
    slow = ctx.startSlowUpload({
      filename: 'words.json',
      headBody: Buffer.from('[{"kind":"word","doc":{"vi":"ca"'),
      tailBody: Buffer.from(',"en":"eggplant"}}]'),
    });
    await slow.sendHead();
    // Với mã hiện tại (stream trong giao dịch) hoặc khi chuyển blob.put ra ngoài giao dịch, firstPutStarted giải sớm.
    // Vẫn có giới hạn chờ để không treo nếu bản sửa ghi đệm vào tệp tạm cục bộ trước khi gọi blob.put.
    await waitForPutOrDelay(ctx.firstPutStarted, PUT_WAIT_TIMEOUT_MS);

    const releaseRes = await ctx.httpRequest({
      method: 'POST',
      path: '/admin/v1/content/release',
      timeoutMs: LOCK_OP_TIMEOUT_MS,
    });
    assert.equal(releaseRes.statusCode, 200, releaseRes.body);
    assert.equal(JSON.parse(releaseRes.body).version, 1);

    const uploadRes = await slow.finish();
    assert.equal(uploadRes.statusCode, 202, uploadRes.body);
    const { jobId } = JSON.parse(uploadRes.body);
    assert.ok(jobId);

    const jobs = await ctx.db.select().from(schema.contentJobs).where(eq(schema.contentJobs.id, jobId));
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].kind, 'import');
    assert.equal(jobs[0].status, 'queued');
    assert.deepEqual(jobs[0].payload, { format: 'json', name: 'words.json' });
    assert.equal(await ctx.blob.exists(`content/import/${jobId}.json`), true);
  } finally {
    if (slow && !slow.req.destroyed) slow.req.destroy();
    await ctx.closeAll();
  }
});

test('tải tệp nhập bị ngắt giữa chừng không để lại job hay tệp nguồn', async (t) => {
  const ctx = await importContext(t);
  let slow;
  try {
    slow = ctx.startSlowUpload({
      filename: 'aborted.json',
      headBody: Buffer.from('[{"kind":"word","doc":{"vi":"ca"'),
      tailBody: Buffer.from(',"en":"eggplant"}}]'),
    });
    await slow.sendHead();
    await waitForPutOrDelay(ctx.firstPutStarted, 500);
    if (ctx.putEvents.length > 0) await delay(50);

    slow.req.destroy();
    await withTimeout(slow.closed, CLEANUP_TIMEOUT_MS, 'aborted upload socket did not close');
    if (ctx.putEvents.length > 0) {
      await withTimeout(
        Promise.allSettled(ctx.putEvents.map((e) => e.settled)),
        UPLOAD_FINISH_TIMEOUT_MS,
        'blob.put did not settle after aborted upload'
      );
    }
    await delay(100);

    // Đảm bảo khóa kho và kết nối DB đã được giải phóng sau khi ngắt.
    const releaseRes = await ctx.httpRequest({
      method: 'POST',
      path: '/admin/v1/content/release',
      timeoutMs: LOCK_OP_TIMEOUT_MS,
    });
    assert.equal(releaseRes.statusCode, 200, releaseRes.body);

    const jobs = await ctx.db.select().from(schema.contentJobs);
    assert.deepEqual(jobs, []);
    const audits = await ctx.db
      .select()
      .from(schema.adminAuditLog)
      .where(eq(schema.adminAuditLog.action, 'content.import.queue'));
    assert.deepEqual(audits, []);
    assert.equal(await ctx.blob.totalBytes('content/import/', { fresh: true }), 0);
    assert.deepEqual(await listDir(join(ctx.directory, 'content', 'import')), []);
    assert.deepEqual(await listDir(join(ctx.directory, '.tmp')), []);
  } finally {
    if (slow && !slow.req.destroyed) slow.req.destroy();
    await ctx.closeAll();
  }
});

async function withPrivateTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'cutit-import-tempcheck-'));
  const saved = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
  process.env.TMPDIR = dir;
  process.env.TMP = dir;
  process.env.TEMP = dir;
  try {
    return await fn(dir);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
}

async function listImportTempDirs(dir) {
  return (await listDir(dir)).filter((name) => name.startsWith('cutit-import-'));
}

async function waitForImportTempDirs(dir, expectedCount, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entries = await listImportTempDirs(dir);
    if (entries.length === expectedCount) return entries;
    await delay(10);
  }
  const found = await listImportTempDirs(dir);
  throw new Error(`expected ${expectedCount} cutit-import-* temp dir(s) in ${dir} within ${timeoutMs}ms, found ${found.length}: ${found.join(', ')}`);
}

async function waitForNoImportTempDirs(dir, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entries = await listImportTempDirs(dir);
    if (entries.length === 0) return;
    await delay(10);
  }
  const remaining = await listImportTempDirs(dir);
  throw new Error(`expected no cutit-import-* temp dirs in ${dir} within ${timeoutMs}ms, found: ${remaining.join(', ')}`);
}

test('hàng chờ nhập đầy trả 429 ngay khi thân yêu cầu chưa gửi xong và không để lại thư mục tạm', async (t) => {
  const ctx = await importContext(t);
  let blocked;
  await withPrivateTempDir(async (tempRoot) => {
    try {
      for (let i = 0; i < CONTENT_LIMITS.importPendingPerEditor; i++) {
        const upload = ctx.startSlowUpload({
          filename: `queued-${i}.json`,
          headBody: Buffer.from('['),
          tailBody: Buffer.from(']'),
        });
        await upload.sendHead();
        const res = await upload.finish();
        assert.equal(res.statusCode, 202, res.body);
      }

      blocked = ctx.startSlowUpload({
        filename: 'blocked.json',
        headBody: Buffer.from('[{"kind":"word","doc":{"vi":"ca"'),
        tailBody: Buffer.from(',"en":"eggplant"}}]'),
      });
      await blocked.sendHead();
      // Không gọi blocked.finish(): phản hồi 429 phải về ngay khi thân yêu cầu chưa gửi xong.
      const res = await withTimeout(blocked.response, LOCK_OP_TIMEOUT_MS, 'full queue upload did not return 429 before body finished');
      assert.equal(res.statusCode, 429, res.body);
      assert.deepEqual(JSON.parse(res.body), { error: 'import_queue_full' });

      if (!blocked.req.destroyed) blocked.req.destroy();
      await withTimeout(blocked.closed, CLEANUP_TIMEOUT_MS, 'blocked upload socket did not close');
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);
      const jobs = await ctx.db.select().from(schema.contentJobs);
      assert.equal(jobs.length, CONTENT_LIMITS.importPendingPerEditor);
    } finally {
      if (blocked && !blocked.req.destroyed) blocked.req.destroy();
      await ctx.closeAll();
    }
  });
});

test('vượt trần lượt tải đồng thời cùng người trả 429, tải lại được sau khi xong hoặc bị ngắt và dọn hết thư mục tạm', async (t) => {
  const ctx = await importContext(t);
  const limit = CONTENT_LIMITS.importPendingPerEditor;
  const active = [];
  const all = [];
  await withPrivateTempDir(async (tempRoot) => {
    try {
      for (let i = 0; i < limit; i++) {
        const upload = ctx.startSlowUpload({
          filename: `active-${i}.json`,
          headBody: Buffer.from('[{"kind":"word","doc":{"vi":"ca"'),
          tailBody: Buffer.from(',"en":"eggplant"}}]'),
        });
        active.push(upload);
        all.push(upload);
        await upload.sendHead();
      }
      await waitForImportTempDirs(tempRoot, limit, LOCK_OP_TIMEOUT_MS);

      const overLimit = ctx.startSlowUpload({
        filename: 'over-limit.json',
        headBody: Buffer.from('['),
        tailBody: Buffer.from(']'),
      });
      all.push(overLimit);
      await overLimit.sendHead();
      const dupRes = await withTimeout(overLimit.response, LOCK_OP_TIMEOUT_MS, 'upload over per-editor limit did not return 429');
      assert.equal(dupRes.statusCode, 429, dupRes.body);
      assert.deepEqual(JSON.parse(dupRes.body), { error: 'import_queue_full' });
      if (!overLimit.req.destroyed) overLimit.req.destroy();
      await withTimeout(overLimit.closed, CLEANUP_TIMEOUT_MS, 'over-limit upload socket did not close');

      const aborted = active.pop();
      aborted.req.destroy();
      await withTimeout(aborted.closed, CLEANUP_TIMEOUT_MS, 'aborted upload socket did not close');
      await waitForImportTempDirs(tempRoot, limit - 1, CLEANUP_TIMEOUT_MS);

      const afterAbort = ctx.startSlowUpload({
        filename: 'after-abort.json',
        headBody: Buffer.from('[{"kind":"word","doc":{"vi":"ca"'),
        tailBody: Buffer.from(',"en":"eggplant"}}]'),
      });
      active.push(afterAbort);
      all.push(afterAbort);
      await afterAbort.sendHead();
      await waitForImportTempDirs(tempRoot, limit, LOCK_OP_TIMEOUT_MS);

      const overLimitAgain = ctx.startSlowUpload({
        filename: 'over-limit-again.json',
        headBody: Buffer.from('['),
        tailBody: Buffer.from(']'),
      });
      all.push(overLimitAgain);
      await overLimitAgain.sendHead();
      const dupAbortRes = await withTimeout(overLimitAgain.response, LOCK_OP_TIMEOUT_MS, 'upload over per-editor limit after replacement did not return 429');
      assert.equal(dupAbortRes.statusCode, 429, dupAbortRes.body);
      assert.deepEqual(JSON.parse(dupAbortRes.body), { error: 'import_queue_full' });
      if (!overLimitAgain.req.destroyed) overLimitAgain.req.destroy();
      await withTimeout(overLimitAgain.closed, CLEANUP_TIMEOUT_MS, 'over-limit upload socket did not close');

      const results = await Promise.all(active.map((upload) => upload.finish()));
      for (const res of results) assert.equal(res.statusCode, 202, res.body);
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);

      // Giải phóng hàng chờ DB để xác nhận bộ đếm lượt tải trong bộ nhớ đã được nhả sau khi hoàn tất.
      await ctx.db.update(schema.contentJobs).set({ status: 'failed' });
      const afterFinish = ctx.startSlowUpload({
        filename: 'after-finish.json',
        headBody: Buffer.from('['),
        tailBody: Buffer.from(']'),
      });
      all.push(afterFinish);
      await afterFinish.sendHead();
      const afterFinishRes = await afterFinish.finish();
      assert.equal(afterFinishRes.statusCode, 202, afterFinishRes.body);
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);
    } finally {
      for (const upload of all) {
        if (upload && !upload.req.destroyed) upload.req.destroy();
      }
      await ctx.closeAll();
    }
  });
});

test('tải tệp nhập vượt trần 413 không để lại thư mục tạm cutit-import-*', async (t) => {
  const ctx = await importContext(t);
  await withPrivateTempDir(async (tempRoot) => {
    try {
      const boundary = 'cutit-too-large-boundary';
      const payload = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\n` +
          'Content-Disposition: form-data; name="file"; filename="too-large.json"\r\n' +
          'Content-Type: application/json\r\n\r\n'
        ),
        Buffer.alloc(CONTENT_LIMITS.importFileBytes + 1, 0x20),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/admin/v1/content/import',
        headers: {
          ...ctx.reviewer,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload,
      });
      assert.equal(res.statusCode, 413, res.body);
      assert.deepEqual(res.json(), { error: 'file_too_large' });
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);
      assert.deepEqual(await ctx.db.select().from(schema.contentJobs), []);
    } finally {
      await ctx.closeAll();
    }
  });
});


async function failedImport(ctx, ownerId) {
  const [job] = await ctx.db.insert(schema.contentJobs).values({
    kind: 'import', status: 'failed', payload: { format: 'json', name: 'old.json' }, error: 'read_failed', createdBy: ownerId,
  }).returning();
  return job;
}

function retryUpload(ctx, oldId, headers) {
  return ctx.startSlowUpload({
    path: `/admin/v1/jobs/${oldId}/retry`, headers, filename: 'retry.json',
    headBody: Buffer.from('['), tailBody: Buffer.from(']'),
  });
}

test('thử lại tải chậm không giữ khóa phát hành, kiểm lại dung lượng và trả 507 không ghi lượt mới', async (t) => {
  const capBytes = 8 * 1024 * 1024;
  const ctx = await importContext(t, { CONTENT_BLOB_CAP_MB: '8' });
  await withPrivateTempDir(async (tempRoot) => {
    let slow;
    try {
      const owner = await ctx.setupOwner();
      const old = await failedImport(ctx, owner.userId);
      slow = retryUpload(ctx, old.id, owner.headers);
      await slow.sendHead();
      await waitForImportTempDirs(tempRoot, 1, LOCK_OP_TIMEOUT_MS);
      assert.equal(ctx.putEvents.length, 0, 'không chuyển tệp khách vào kho khi đang tải');
      const published = await ctx.httpRequest({ method: 'POST', path: '/admin/v1/content/release' });
      assert.equal(published.statusCode, 200, published.body);
      const remaining = capBytes - await ctx.blob.totalBytes('content/', { fresh: true });
      assert.ok(remaining > 0);
      await ctx.blob.put('content/test/filled.json', Readable.from([Buffer.alloc(remaining, 0x20)]),
        { contentType: 'application/json', maxBytes: remaining });
      const result = await slow.finish();
      assert.equal(result.statusCode, 507, result.body);
      assert.deepEqual(JSON.parse(result.body), { error: 'content_storage_full' });
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);
      const rows = await ctx.db.select().from(schema.contentJobs);
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0].payload, old.payload);
      const audits = await ctx.db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.import.retry'));
      assert.deepEqual(audits, []);
      assert.equal(await ctx.blob.totalBytes('content/import/', { fresh: true }), 0);
    } finally {
      if (slow && !slow.req.destroyed) slow.req.destroy();
      await ctx.closeAll();
    }
  });
});

test('thử lại và nhập mới dùng chung trần tải, ngắt thử lại nhả chỗ và dọn sạch', async (t) => {
  const ctx = await importContext(t);
  const uploads = [];
  await withPrivateTempDir(async (tempRoot) => {
    try {
      const owner = await ctx.setupOwner();
      const old = await failedImport(ctx, owner.userId);
      const slow = retryUpload(ctx, old.id, owner.headers);
      uploads.push(slow);
      await slow.sendHead();
      const active = [];
      for (let i = 1; i < CONTENT_LIMITS.importPendingPerEditor; i++) {
        const upload = ctx.startSlowUpload({ headers: owner.headers, filename: `new-${i}.json`, headBody: Buffer.from('['), tailBody: Buffer.from(']') });
        uploads.push(upload);
        active.push(upload);
        await upload.sendHead();
      }
      await waitForImportTempDirs(tempRoot, CONTENT_LIMITS.importPendingPerEditor, LOCK_OP_TIMEOUT_MS);
      const extra = retryUpload(ctx, old.id, owner.headers);
      uploads.push(extra);
      await extra.sendHead();
      const rejection = await withTimeout(extra.response, LOCK_OP_TIMEOUT_MS, 'retry over shared cap did not return 429');
      assert.equal(rejection.statusCode, 429, rejection.body);
      assert.deepEqual(JSON.parse(rejection.body), { error: 'import_queue_full' });
      extra.req.destroy();
      await withTimeout(extra.closed, CLEANUP_TIMEOUT_MS, 'blocked retry socket did not close');
      slow.req.destroy();
      await withTimeout(slow.closed, CLEANUP_TIMEOUT_MS, 'aborted retry socket did not close');
      await waitForImportTempDirs(tempRoot, CONTENT_LIMITS.importPendingPerEditor - 1, CLEANUP_TIMEOUT_MS);
      const replacement = ctx.startSlowUpload({ headers: owner.headers, filename: 'replacement.json', headBody: Buffer.from('['), tailBody: Buffer.from(']') });
      uploads.push(replacement);
      active.push(replacement);
      await replacement.sendHead();
      await waitForImportTempDirs(tempRoot, CONTENT_LIMITS.importPendingPerEditor, LOCK_OP_TIMEOUT_MS);
      for (const res of await Promise.all(active.map(u => u.finish()))) assert.equal(res.statusCode, 202, res.body);
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);
      const rows = await ctx.db.select().from(schema.contentJobs);
      assert.equal(rows.filter(r => r.status === 'queued').length, CONTENT_LIMITS.importPendingPerEditor);
      assert.deepEqual(rows.find(r => r.id === old.id).payload, old.payload);
      assert.deepEqual(await ctx.db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.import.retry')), []);
    } finally {
      for (const u of uploads) if (!u.req.destroyed) u.req.destroy();
      await ctx.closeAll();
    }
  });
});

test('hai lượt thử lại tải đồng thời chỉ tạo một job, một nguồn và một audit nguyên tử', async (t) => {
  const ctx = await importContext(t);
  const uploads = [];
  await withPrivateTempDir(async (tempRoot) => {
    try {
      const owner = await ctx.setupOwner();
      const old = await failedImport(ctx, owner.userId);
      for (let i = 0; i < 2; i++) {
        const u = retryUpload(ctx, old.id, owner.headers);
        uploads.push(u);
        await u.sendHead();
      }
      await waitForImportTempDirs(tempRoot, 2, LOCK_OP_TIMEOUT_MS);
      const results = await Promise.all(uploads.map(u => u.finish()));
      assert.deepEqual(results.map(r => r.statusCode).sort(), [202, 409], results.map(r => r.body).join('; '));
      const { jobId } = JSON.parse(results.find(r => r.statusCode === 202).body);
      assert.deepEqual(JSON.parse(results.find(r => r.statusCode === 409).body), { error: 'job_not_retryable' });
      await waitForNoImportTempDirs(tempRoot, CLEANUP_TIMEOUT_MS);
      const rows = await ctx.db.select().from(schema.contentJobs);
      assert.equal(rows.length, 2);
      assert.equal(rows.find(r => r.id === old.id).payload.retryJobId, jobId);
      const retry = rows.find(r => r.id === jobId);
      assert.equal(retry.createdBy, owner.userId);
      assert.equal(retry.status, 'queued');
      const audits = await ctx.db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.import.retry'));
      assert.equal(audits.length, 1);
      assert.equal(audits[0].actorUserId, owner.userId);
      assert.equal(audits[0].targetId, old.id);
      assert.deepEqual(audits[0].meta, { jobId });
      assert.deepEqual(await listDir(join(ctx.directory, 'content', 'import')), [`${jobId}.json`]);
    } finally {
      for (const u of uploads) if (!u.req.destroyed) u.req.destroy();
      await ctx.closeAll();
    }
  });
});
