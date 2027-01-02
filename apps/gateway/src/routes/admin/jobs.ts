import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import { and, count, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import {
  AdminContentJobCancelResultSchema,
  AdminContentJobsQuerySchema,
  AdminContentJobsResponseSchema,
  CONTENT_JOB_CANCELLED_ERROR,
  CONTENT_JOB_ERROR_MAX,
  ContentJobFormatSchema
} from '@vietlearning/contracts/api';
import {
  ContentImportAiFormatSchema, ContentImportAiQuotaError, ContentImportFormatSchema, ContentImportJobIdSchema
} from '@vietlearning/contracts/api/content-import';
import type { RouteDeps } from '../../app.js';
import { schema } from '../../db/client.js';
import { importQueueFull } from '../../jobs/contentJobs.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { multipartParts, MULTIPART_OVERHEAD_BYTES } from '../../lib/multipartBody.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { insertAdminAudit } from '../../services/admin/audit.js';
import { AuditLog } from '../../services/audit/audit.js';
import { BLOB_CONTENT_TYPES, BlobError, BlobTooLargeError } from '../../services/blob/BlobStore.js';
import { importBlobKey } from '../../services/content/import/types.js';
import { createImportUploadStage, discardImportRest, type ImportUploadLimiter } from '../../services/content/import/uploadStaging.js';
import { CONTENT_LIMITS, contentBytesRemaining, lockContentStorage } from '../../services/content/limits.js';
import type { Guard } from './feedback.js';

const jobs = schema.contentJobs;
const retryAction = 'content.import.retry';
const retried = sql<boolean>`coalesce(${jobs.payload} ? 'retryJobId', false)`;
const retryFields = { kind: jobs.kind, status: jobs.status, error: jobs.error, format: sql<string | null>`${jobs.payload}->>'format'`, retried };
function ensureRetryable(original: { kind: string; status: string; error: string | null; format: string | null; retried: boolean } | undefined, format: string) {
  if (!original) throw new BlobError(404, 'job_not_found', 'Không tìm thấy việc nền');
  if (original.kind !== 'import' || original.status !== 'failed' || original.retried || original.error === CONTENT_JOB_CANCELLED_ERROR) {
    throw new BlobError(409, 'job_not_retryable', 'Việc nền không thể chạy lại');
  }
  if (format !== original.format) throw new BlobError(415, 'retry_format_mismatch', 'Cần tệp cùng định dạng');
}

const shortError = (err: string | null): string | null => {
  if (!err) return null;
  const clean = err.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  return clean.length > CONTENT_JOB_ERROR_MAX ? `${clean.slice(0, CONTENT_JOB_ERROR_MAX - 1)}…` : clean;
};

/**
 * `GET /admin/v1/jobs` — danh sách việc nền `content_jobs` (chỉ đọc, chỉ chủ app).
 * Không trả `payload`, `result`, tên tệp gốc, `lockedBy` hay UUID đầy đủ của người tạo.
 */
export const adminJobsRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard; uploads: ImportUploadLimiter }> = async (
  server, { db, guard, blob, clock, config, settings, audit, contentLlm, contentJobs, uploads }
) => {
  server.get('/jobs', { preHandler: guard('owner') }, async (req, reply) => {
    const q = parseOr400(AdminContentJobsQuerySchema, req.query, reply);
    if (!q) return reply;
    const cursor = q.cursor ? decodeCursor(q.cursor) : null;
    if (q.cursor && !cursor) return reply.status(400).send({ error: 'invalid_request', message: 'cursor không hợp lệ' });

    const d = await db.get();
    const rows = await d
      .select({
        id: jobs.id,
        kind: jobs.kind,
        status: jobs.status,
        format: sql<string | null>`${jobs.payload}->>'format'`,
        error: jobs.error,
        createdBy: jobs.createdBy,
        createdAt: jobs.createdAt,
        updatedAt: jobs.updatedAt,
        retried,
        createdAtText: sql<string>`${jobs.createdAt}::text`
      })
      .from(jobs)
      .where(
        and(
          q.kind ? eq(jobs.kind, q.kind) : undefined,
          q.status ? eq(jobs.status, q.status) : undefined,
          cursor ? sql`(${jobs.createdAt}, ${jobs.id}) < (${cursor.t}::timestamptz, ${cursor.i}::uuid)` : undefined
        )
      )
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(q.limit + 1);

    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return respond(AdminContentJobsResponseSchema, {
      items: page.map((r) => {
        const format = r.kind === 'import' ? ContentJobFormatSchema.safeParse(r.format) : null;
        return {
          id: r.id,
          kind: r.kind,
          status: r.status,
          format: format?.success ? format.data : null,
          error: shortError(r.error),
          createdByShort: r.createdBy ? r.createdBy.slice(0, 8) : null,
          retried: r.retried,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString()
        };
      }),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.createdAtText, last.id) : null
    });
  });

  server.post('/jobs/:jobId/cancel', { preHandler: guard('owner') }, async (req, reply) => {
    const params = parseOr400(ContentImportJobIdSchema, req.params, reply);
    if (!params) return reply;
    const actor = req.admin!.userId;
    const d = await db.get();
    try {
      const cancelled = await d.transaction(async (tx) => {
        const [existing] = await tx.select().from(jobs).where(eq(jobs.id, params.jobId)).for('update');
        if (!existing) throw new BlobError(404, 'job_not_found', 'Không tìm thấy việc nền');
        if (existing.status !== 'queued') throw new BlobError(409, 'job_not_cancellable', 'Chỉ hủy được việc nền đang chờ');
        const now = clock();
        const [updated] = await tx
          .update(jobs)
          .set({
            status: 'failed',
            error: CONTENT_JOB_CANCELLED_ERROR,
            lockedBy: null,
            lockedUntil: null,
            updatedAt: now
          })
          .where(and(eq(jobs.id, params.jobId), eq(jobs.status, 'queued')))
          .returning({ id: jobs.id, updatedAt: jobs.updatedAt });
        if (!updated) throw new BlobError(409, 'job_not_cancellable', 'Chỉ hủy được việc nền đang chờ');
        const format = existing.kind === 'import'
          ? ContentJobFormatSchema.safeParse((existing.payload as { format?: unknown } | null)?.format)
          : null;
        const context = AuditLog.context(req);
        await insertAdminAudit(tx, {
          actorUserId: actor,
          actorKind: 'user',
          action: 'content.job_cancel',
          targetType: 'content_job',
          targetId: params.jobId,
          meta: { kind: existing.kind, ...(format?.success ? { format: format.data } : {}) },
          ipHash: context.ip ? audit.hashIp(context.ip) : null,
          userAgent: context.userAgent
        });
        return {
          id: updated.id,
          updatedAt: updated.updatedAt.toISOString(),
          importFormat: format?.success ? format.data : null
        };
      });
      if (cancelled.importFormat) {
        await blob.delete(importBlobKey(params.jobId, cancelled.importFormat)).catch(() => {
          req.log.warn({ jobId: params.jobId }, 'content import cancelled source cleanup failed');
        });
      }
      return respond(AdminContentJobCancelResultSchema, {
        id: cancelled.id,
        status: 'failed',
        error: CONTENT_JOB_CANCELLED_ERROR,
        updatedAt: cancelled.updatedAt
      });
    } catch (error) {
      if (error instanceof BlobError) return reply.status(error.statusCode).send({ error: error.code });
      throw error;
    }
  });

  server.post('/jobs/:jobId/retry', { preHandler: guard('owner') }, async (req, reply) => {
    const params = parseOr400(ContentImportJobIdSchema, req.params, reply);
    if (!params) return reply;
    if (!req.isMultipart()) return reply.status(415).send({ error: 'unsupported_media_type' });
    const actor = req.admin!.userId;
    const jobId = randomUUID();
    const release = uploads.tryAcquire(actor);
    if (!release) {
      discardImportRest(req);
      return reply.header('connection', 'close').status(429).send({ error: 'import_queue_full' });
    }
    const staged = createImportUploadStage();
    const capBytes = config.CONTENT_BLOB_CAP_MB * 1024 ** 2;
    let sourceKey: string | undefined;
    let queued = false;
    let input: import('node:stream').Readable | undefined;
    try {
      const d = await db.get();
      if (await importQueueFull(d, actor)) {
        discardImportRest(req);
        return reply.header('connection', 'close').status(429).send({ error: 'import_queue_full' });
      }
      const parts = multipartParts(req, reply, CONTENT_LIMITS.zipBytes + MULTIPART_OVERHEAD_BYTES, {
        throwFileSizeLimit: false,
        limits: { fileSize: CONTENT_LIMITS.zipBytes + 1, files: 1, fields: 0, parts: 2 }
      });
      const first = await parts.next();
      const part = first.done ? undefined : first.value;
      if (part?.type === 'file') input = part.file;
      if (part?.type !== 'file' || part.fieldname !== 'file') return reply.status(400).send({ error: 'invalid_request' });
      const format = ContentImportFormatSchema.safeParse(extname(part.filename).slice(1).toLowerCase());
      if (!format.success) return reply.status(415).send({ error: 'import_unsupported_format' });
      const usesAi = ContentImportAiFormatSchema.safeParse(format.data).success;
      if (usesAi && (!config.CONTENT_AI_IMPORT_ENABLED || !(await settings.enabled('aiImport')))) {
        return reply.status(503).send({ error: 'ai_import_disabled' });
      }

      // Cũng không nhận tệp/lượt chạy lại nếu nguồn nhập AI chưa được dựng.
      if (usesAi && !contentLlm) return reply.status(503).send({ error: 'ai_unavailable' });

      // Kiểm nhanh trước khi tải hết tệp; kiểm lại khóa hàng trong giao dịch nhận việc.
      const [candidate] = await d.select(retryFields).from(jobs).where(eq(jobs.id, params.jobId));
      ensureRetryable(candidate, format.data);
      if (!(await contentBytesRemaining(blob, capBytes))) {
        part.file.resume();
        return reply.status(507).send({ error: 'content_storage_full' });
      }
      const { tempFile, bytes, fileLimit } = await staged.stage(part.file, jobId, format.data);
      if (!(await parts.next()).done) throw new BlobError(400, 'invalid_request', 'Tệp nhập không hợp lệ');

      await d.transaction(async (tx) => {
        await lockContentStorage(tx);
        const [original] = await tx.select(retryFields).from(jobs).where(eq(jobs.id, params.jobId)).for('update');
        ensureRetryable(original, format.data);
        const now = clock();
        if (await importQueueFull(tx, actor)) throw new BlobError(429, 'import_queue_full', 'Hàng chờ nhập đã đầy');
        if (usesAi) {
          const [usage] = await tx.select({ total: count() }).from(jobs).where(and(
            eq(jobs.kind, 'import'), eq(jobs.createdBy, actor), gt(jobs.createdAt, new Date(now.getTime() - 86_400_000)),
            inArray(sql<string>`${jobs.payload}->>'format'`, ContentImportAiFormatSchema.options)
          ));
          if (usage.total >= config.CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY) {
            throw new BlobError(429, ContentImportAiQuotaError, 'Đã hết hạn mức nhập bằng AI');
          }
        }
        const remaining = await contentBytesRemaining(blob, capBytes);
        if (!remaining || bytes > remaining) throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
        const key = importBlobKey(jobId, format.data);
        sourceKey = key;
        const fileStream = createReadStream(tempFile);
        try {
          await blob.put(key, fileStream, { contentType: BLOB_CONTENT_TYPES[format.data]!, maxBytes: Math.min(remaining, fileLimit) });
        } catch (error) {
          if (error instanceof BlobTooLargeError && remaining < fileLimit) {
            throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
          }
          throw error;
        } finally {
          fileStream.destroy();
        }
        await tx.insert(jobs).values({
          id: jobId, kind: 'import', status: 'queued', payload: { format: format.data, name: part.filename },
          createdBy: actor, createdAt: now, updatedAt: now
        });
        // Worker có thể vẫn dọn tệp của lượt cũ. Lượt mới dùng khóa tệp theo ID riêng.
        await tx.update(jobs).set({ payload: sql`${jobs.payload} || jsonb_build_object('retryJobId', ${jobId}::text)` })
          .where(eq(jobs.id, params.jobId));
        const context = AuditLog.context(req);
        await insertAdminAudit(tx, {
          actorUserId: actor, actorKind: 'user', action: retryAction, targetType: 'content_import',
          targetId: params.jobId, meta: { jobId }, ipHash: context.ip ? audit.hashIp(context.ip) : null,
          userAgent: context.userAgent
        });
      }, { isolationLevel: 'read committed' });

      queued = true;
      contentJobs?.wake();
      return reply.status(202).send(respond(ContentImportJobIdSchema, { jobId }));
    } catch (error) {
      if (error instanceof BlobError) return reply.status(error.statusCode).send({ error: error.code });
      const code = (error as { code?: string })?.code;
      if (code === 'FST_REQ_FILE_TOO_LARGE') return reply.status(413).send({ error: 'file_too_large' });
      if (code && ['FST_PARTS_LIMIT', 'FST_FILES_LIMIT', 'FST_FIELDS_LIMIT'].includes(code)) {
        return reply.status(400).send({ error: 'invalid_request' });
      }
      throw error;
    } finally {
      release();
      input?.resume();
      await staged.cleanup(req.log, jobId);
      if (sourceKey && !queued) {
        try {
          const d = await db.get();
          const [committed] = await d.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId));
          if (committed) contentJobs?.wake();
          else await blob.delete(sourceKey);
        } catch {
          req.log.warn({ jobId }, 'content import retry source cleanup failed');
        }
      }
    }
  });
};
