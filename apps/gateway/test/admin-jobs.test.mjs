import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { CONTENT_JOB_CANCELLED_ERROR, CONTENT_JOB_ERROR_MAX } from '@vietlearning/contracts/api';
import { schema } from '../dist/db/client.js';
import { bearer, createAdmin, enrollFully, makeAdminApp, makeStaff, registerUser } from './admin-helpers.mjs';

const s = schema;
const get = (ctx, url, token) => ctx.app.inject({ url, headers: token ? bearer(token) : {} });

async function setup() {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000' });
  const staff = await makeStaff(ctx, 'chu.app');
  const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
  return { ctx, owner, ownerId: staff.userId };
}

test('việc nền content_jobs: chỉ owner được xem', async () => {
  const { ctx } = await setup();
  try {
    const u = await registerUser(ctx, 'lan.anh');
    assert.equal((await get(ctx, '/admin/v1/jobs')).statusCode, 401);
    assert.equal((await get(ctx, '/admin/v1/jobs', u.appAccessToken)).statusCode, 401);
    for (const role of ['support', 'editor', 'reviewer']) {
      await createAdmin(ctx, `nv.${role}`, role);
      assert.equal((await get(ctx, '/admin/v1/jobs', (await enrollFully(ctx, `nv.${role}`)).accessToken)).statusCode, 403, role);
    }
  } finally {
    await ctx.close();
  }
});

test('chủ app gửi lại tệp và chỉ xếp một lượt chạy lại, audit cùng lượt ghi', async () => {
  const { ctx, owner, ownerId } = await setup();
  try {
    const d = await ctx.db();
    const [failed, tts] = await d.insert(s.contentJobs).values([
      { kind: 'import', status: 'failed', payload: { format: 'json' }, error: 'read_failed', createdBy: ownerId },
      { kind: 'tts', status: 'failed', payload: {} }
    ]).returning();
    const boundary = 'retry-job-test';
    const retry = (id, token, filename = 'words.json') => ctx.app.inject({
      method: 'POST', url: `/admin/v1/jobs/${id}/retry`,
      headers: { ...bearer(token), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n\r\n[]\r\n--${boundary}--\r\n`
    });
    await createAdmin(ctx, 'nv.editor', 'editor');
    const { accessToken: editor } = await enrollFully(ctx, 'nv.editor');
    assert.equal((await retry(failed.id, editor)).statusCode, 403);
    assert.equal((await retry(tts.id, owner)).statusCode, 409);
    assert.equal((await retry(failed.id, owner, 'words.csv')).statusCode, 415);
    const results = await Promise.all([retry(failed.id, owner), retry(failed.id, owner)]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [202, 409], results.map((r) => r.body).join('\n'));
    const { jobId } = results.find((r) => r.statusCode === 202).json();
    assert.notEqual(jobId, failed.id);
    const [record] = await d.select().from(s.adminAuditLog).where(eq(s.adminAuditLog.action, 'content.import.retry'));
    assert.equal(record.actorUserId, ownerId);
    assert.equal(record.targetId, failed.id);
    assert.deepEqual(record.meta, { jobId });
    const jobs = (await get(ctx, '/admin/v1/jobs', owner)).json().items;
    assert.equal(jobs.find((job) => job.id === failed.id).retried, true);
    assert.equal(jobs.find((job) => job.id === jobId).status, 'queued');
    await ctx.app.contentJobs.runIfNeeded();
    const [processed] = await d.select().from(s.contentJobs).where(eq(s.contentJobs.id, jobId));
    assert.notEqual(processed.status, 'queued');
    assert.notEqual(processed.error, 'read_failed');
  } finally {
    await ctx.close();
  }
});

test('việc nền content_jobs: lọc loại/trạng thái, rút gọn lỗi, ẩn payload/result/tên tệp/UUID đầy đủ, phân trang', async () => {
  const { ctx, owner, ownerId } = await setup();
  try {
    const d = await ctx.db();
    const longErr = 'loi\n\ndai   ' + 'x'.repeat(250);
    const [j1, j2, j3] = await d.insert(s.contentJobs).values([
      {
        kind: 'import',
        status: 'failed',
        payload: { format: 'csv', name: 'bi-mat-ten-tep.csv', secretField: 'khong-duoc-lo' },
        result: { detail: 'chi-tiet-noi-bo' },
        error: longErr,
        createdBy: ownerId,
        lockedBy: 'worker-secret',
        createdAt: new Date('2026-12-20T01:00:00.000Z'),
        updatedAt: new Date('2026-12-20T01:05:00.000Z')
      },
      {
        kind: 'tts',
        status: 'ready',
        payload: { format: 'wav', text: 'khong-duoc-lo' },
        result: { audioId: 'a1' },
        error: null,
        createdBy: null,
        createdAt: new Date('2026-12-21T01:00:00.000Z'),
        updatedAt: new Date('2026-12-21T01:01:00.000Z')
      },
      {
        kind: 'import',
        status: 'queued',
        payload: { format: 'la-format', name: 'other.bin' },
        error: null,
        createdBy: ownerId,
        createdAt: new Date('2026-12-22T01:00:00.000Z'),
        updatedAt: new Date('2026-12-22T01:00:00.000Z')
      }
    ]).returning();

    const allRes = await get(ctx, '/admin/v1/jobs', owner);
    assert.equal(allRes.statusCode, 200, allRes.body);
    const all = allRes.json();
    assert.deepEqual(all.items.map((i) => i.id), [j3.id, j2.id, j1.id]);

    // Không rò rỉ dữ liệu nội bộ
    assert.equal(allRes.body.includes('bi-mat-ten-tep'), false);
    assert.equal(allRes.body.includes('khong-duoc-lo'), false);
    assert.equal(allRes.body.includes('chi-tiet-noi-bo'), false);
    assert.equal(allRes.body.includes('worker-secret'), false);
    assert.equal(allRes.body.includes(ownerId), false);

    // Lỗi rút gọn + format kiểm theo danh sách trắng + createdByShort rút gọn
    const failedJob = all.items.find((i) => i.id === j1.id);
    assert.equal(failedJob.format, 'csv');
    assert.equal(failedJob.error.length, CONTENT_JOB_ERROR_MAX);
    assert.ok(failedJob.error.startsWith('loi dai '));
    assert.ok(failedJob.error.endsWith('…'));
    assert.equal(failedJob.createdByShort, ownerId.slice(0, 8));

    const ttsJob = all.items.find((i) => i.id === j2.id);
    assert.equal(ttsJob.format, null);
    assert.equal(ttsJob.createdByShort, null);

    const unknownFmtJob = all.items.find((i) => i.id === j3.id);
    assert.equal(unknownFmtJob.format, null);

    // Lọc
    assert.deepEqual(
      (await get(ctx, '/admin/v1/jobs?kind=tts', owner)).json().items.map((i) => i.id),
      [j2.id]
    );
    assert.deepEqual(
      (await get(ctx, '/admin/v1/jobs?kind=import&status=failed', owner)).json().items.map((i) => i.id),
      [j1.id]
    );

    // Phân trang
    const p1 = (await get(ctx, '/admin/v1/jobs?limit=2', owner)).json();
    assert.deepEqual(p1.items.map((i) => i.id), [j3.id, j2.id]);
    assert.ok(p1.nextCursor);
    const p2 = (await get(ctx, `/admin/v1/jobs?limit=2&cursor=${encodeURIComponent(p1.nextCursor)}`, owner)).json();
    assert.deepEqual(p2.items.map((i) => i.id), [j1.id]);
    assert.equal(p2.nextCursor, null);

    // Tham số sai
    assert.equal((await get(ctx, '/admin/v1/jobs?kind=other', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/jobs?status=done', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/jobs?cursor=bad', owner)).statusCode, 400);
  } finally {
    await ctx.close();
  }
});

test('hủy việc nền đang chờ: chỉ owner, chỉ queued, giữ lịch sử, chặn chạy lại và ghi audit', async () => {
  const { ctx, owner, ownerId } = await setup();
  try {
    const d = await ctx.db();
    const [queued, running, ready] = await d.insert(s.contentJobs).values([
      { kind: 'import', status: 'queued', payload: { format: 'csv' }, createdBy: ownerId },
      { kind: 'import', status: 'running', payload: { format: 'json' }, createdBy: ownerId },
      { kind: 'tts', status: 'ready', payload: {}, createdBy: ownerId }
    ]).returning();
    await createAdmin(ctx, 'nv.editor', 'editor');
    const { accessToken: editor } = await enrollFully(ctx, 'nv.editor');
    const cancel = (id, token) => ctx.app.inject({
      method: 'POST', url: `/admin/v1/jobs/${id}/cancel`,
      headers: token ? bearer(token) : {}
    });

    assert.equal((await cancel(queued.id)).statusCode, 401);
    assert.equal((await cancel(queued.id, editor)).statusCode, 403);
    assert.equal((await cancel(running.id, owner)).statusCode, 409);
    assert.equal((await cancel(ready.id, owner)).statusCode, 409);
    assert.equal((await cancel('00000000-0000-4000-8000-000000000000', owner)).statusCode, 404);

    const res = await cancel(queued.id, owner);
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().status, 'failed');
    assert.equal(res.json().error, CONTENT_JOB_CANCELLED_ERROR);

    // Hủy lần 2 bị chặn
    assert.equal((await cancel(queued.id, owner)).statusCode, 409);

    // Giữ lịch sử trong DB
    const [row] = await d.select().from(s.contentJobs).where(eq(s.contentJobs.id, queued.id));
    assert.equal(row.status, 'failed');
    assert.equal(row.error, CONTENT_JOB_CANCELLED_ERROR);

    // Chặn chạy lại việc đã hủy
    const boundary = 'retry-cancelled-job';
    const retryRes = await ctx.app.inject({
      method: 'POST', url: `/admin/v1/jobs/${queued.id}/retry`,
      headers: { ...bearer(owner), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="words.csv"\r\n\r\nvi,en\r\n--${boundary}--\r\n`
    });
    assert.equal(retryRes.statusCode, 409);
    assert.equal(retryRes.json().error, 'job_not_retryable');

    const [auditRow] = await d.select().from(s.adminAuditLog).where(eq(s.adminAuditLog.action, 'content.job_cancel'));
    assert.equal(auditRow.actorUserId, ownerId);
    assert.equal(auditRow.targetType, 'content_job');
    assert.equal(auditRow.targetId, queued.id);
    assert.deepEqual(auditRow.meta, { kind: 'import', format: 'csv' });
  } finally {
    await ctx.close();
  }
});
