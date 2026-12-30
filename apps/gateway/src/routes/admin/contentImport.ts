import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import type { Readable } from 'node:stream';
import { and, count, eq, gt, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  ContentExportQuerySchema, ContentExportSchema, ContentImportAcceptedSchema, ContentImportAcceptSchema, ContentImportAiFormatSchema, ContentImportAiQuotaError,
  ContentImportFormatSchema, ContentImportJobIdSchema, ContentImportJobSchema, ContentImportTemplateSchema, ContentImportTableFormatSchema,
  type ContentImportFormat,
} from '@vietlearning/contracts/api/content-import';
import type { RouteDeps } from '../../app.js';
import { schema, type Db } from '../../db/client.js';
import { expireZipPreviews, importQueueFull } from '../../jobs/contentJobs.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { multipartParts, MULTIPART_OVERHEAD_BYTES } from '../../lib/multipartBody.js';
import { insertAdminAudit, type Tx } from '../../services/admin/audit.js';
import { AuditLog } from '../../services/audit/audit.js';
import { uniqueViolation } from '../../services/auth/accounts.js';
import { BlobError, BlobTooLargeError } from '../../services/blob/BlobStore.js';
import { CONTENT_LIMITS, contentBytesRemaining, lockContentStorage } from '../../services/content/limits.js';
import { acceptImport, ImportAcceptError } from '../../services/content/import/accept.js';
import { exportContent } from '../../services/content/import/export.js';
import { importTemplate } from '../../services/content/import/templates.js';
import { ImportReadError, importBlobKey, type ImportPreview } from '../../services/content/import/types.js';
import { createImportUploadStage, discardImportRest, type ImportUploadLimiter } from '../../services/content/import/uploadStaging.js';
import { WorkflowError } from '../../services/content/workflow.js';
import type { Guard } from './feedback.js';

const jobs = schema.contentJobs;
const aiImportWindowMs = 24 * 60 * 60_000;
const contentTypes: Record<ContentImportFormat, string> = {
  json: 'application/json',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
};

export const adminContentImportRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard; uploads: ImportUploadLimiter }> = async (server, { settings, db, audit, blob, guard, clock, config, contentLlm, contentJobs, uploads }) => {
  const edit = guard(['editor', 'reviewer']);
  const aiImportLimit = config.CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY;
  async function aiImportQuotaReached(query: Db | Tx, userId: string, now: Date) {
    if (aiImportLimit === 0) return true;
    const [result] = await query.select({ total: count() }).from(jobs).where(and(
      eq(jobs.kind, 'import'), eq(jobs.createdBy, userId), gt(jobs.createdAt, new Date(now.getTime() - aiImportWindowMs)),
      inArray(sql<string>`${jobs.payload}->>'format'`, ContentImportAiFormatSchema.options),
    ));
    return result.total >= aiImportLimit;
  }

  function auditContext(req: FastifyRequest, id: string) {
    const context = AuditLog.context(req);
    return {
      actorUserId: req.admin!.userId, actorKind: 'user' as const, targetType: 'content_import', targetId: id,
      ipHash: context.ip ? audit.hashIp(context.ip) : null, userAgent: context.userAgent ?? null,
    };
  }

  server.post('/import', { preHandler: edit }, async (req, reply) => {
    if (!req.isMultipart()) return reply.status(415).send({ error: 'unsupported_media_type' });
    const id = randomUUID();
    const userId = req.admin!.userId;
    const release = uploads.tryAcquire(userId);
    if (!release) {
      discardImportRest(req);
      return reply.header('connection', 'close').status(429).send({ error: 'import_queue_full' });
    }
    let input: Readable | undefined;
    const staged = createImportUploadStage();
    let sourceKey: string | undefined;
    let queued = false;
    const capBytes = config.CONTENT_BLOB_CAP_MB * 1024 ** 2;
    try {
      // Kiểm nhanh không khóa trước khi nhận nội dung tệp; vẫn kiểm lại trong khóa kho bên dưới.
      if (await importQueueFull(await db.get(), userId)) {
        discardImportRest(req);
        return reply.header('connection', 'close').status(429).send({ error: 'import_queue_full' });
      }
      const parts = multipartParts(req, reply, CONTENT_LIMITS.zipBytes + MULTIPART_OVERHEAD_BYTES, {
        throwFileSizeLimit: false,
        limits: { fileSize: CONTENT_LIMITS.zipBytes + 1, files: 1, fields: 0, parts: 2 },
      });
      for await (const part of parts) {
        if (part.type !== 'file' || part.fieldname !== 'file') {
          if (part.type === 'file') part.file.resume();
          return reply.status(400).send({ error: 'invalid_request' });
        }
        input = part.file;
        const format = ContentImportFormatSchema.safeParse(extname(part.filename).slice(1).toLowerCase());
        if (!format.success) {
          part.file.resume();
          return reply.status(415).send({ error: 'import_unsupported_format' });
        }
        const ai = ContentImportAiFormatSchema.safeParse(format.data).success;
        if (ai) {
          if (!config.CONTENT_AI_IMPORT_ENABLED || !(await settings.enabled('aiImport'))) {
            part.file.resume();
            return reply.status(503).send({ error: 'ai_import_disabled' });
          }
          // Công tắc có thể bật dù Gateway chưa dựng được nguồn nhập AI.
          // Không lưu tệp hay tiêu hao lượt khi không thể xử lý ngay từ đầu.
          if (!contentLlm) {
            part.file.resume();
            return reply.status(503).send({ error: 'ai_unavailable' });
          }
          if (await aiImportQuotaReached(await db.get(), userId, clock())) {
            part.file.resume();
            return reply.status(429).send({ error: ContentImportAiQuotaError });
          }
        }
        if (!(await contentBytesRemaining(blob, capBytes))) {
          part.file.resume();
          return reply.status(507).send({ error: 'content_storage_full' });
        }
        const { tempFile, bytes, fileLimit } = await staged.stage(part.file, id, format.data);
        // Đọc hết multipart trước khi khóa kho để phát hiện tệp hoặc trường dư.
        if (!(await parts.next()).done) throw new BlobError(400, 'invalid_request', 'Tệp nhập không hợp lệ');

        const d = await db.get();
        const admission = await d.transaction(async (tx) => {
          await lockContentStorage(tx);
          const now = clock();
          if (ai && await aiImportQuotaReached(tx, userId, now)) return ContentImportAiQuotaError;
          if (await importQueueFull(tx, userId)) return 'import_queue_full';
          const remaining = await contentBytesRemaining(blob, capBytes);
          if (!remaining || bytes > remaining) throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
          const key = importBlobKey(id, format.data);
          sourceKey = key;
          const fileStream = createReadStream(tempFile);
          try {
            await blob.put(key, fileStream, { contentType: contentTypes[format.data], maxBytes: Math.min(remaining, fileLimit) });
          } catch (error) {
            if (error instanceof BlobTooLargeError && remaining < fileLimit) {
              throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
            }
            throw error;
          } finally {
            fileStream.destroy();
          }
          await tx.insert(jobs).values({
            id, kind: 'import', status: 'queued', payload: { format: format.data, name: part.filename },
            createdBy: userId, createdAt: now, updatedAt: now,
          });
          await insertAdminAudit(tx, { ...auditContext(req, id), action: 'content.import.queue' });
          return null;
        }, { isolationLevel: 'read committed' });
        if (admission) return reply.status(429).send({ error: admission });
        queued = true;
        contentJobs?.wake();
        return reply.status(202).send(respond(ContentImportJobIdSchema, { jobId: id }));
      }
      return reply.status(400).send({ error: 'invalid_request' });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'FST_REQ_FILE_TOO_LARGE') return reply.status(413).send({ error: 'file_too_large' });
      if (err instanceof BlobError) return reply.status(err.statusCode).send({ error: err.code });
      if (code && ['FST_PARTS_LIMIT', 'FST_FILES_LIMIT', 'FST_FIELDS_LIMIT'].includes(code)) {
        return reply.status(400).send({ error: 'invalid_request' });
      }
      throw err;
    } finally {
      release();
      input?.resume();
      await staged.cleanup(req.log, id);
      if (sourceKey && !queued) {
        const key = sourceKey;
        try {
          const d = await db.get();
          const [committed] = await d.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, id));
          if (!committed) await blob.delete(key);
          else contentJobs?.wake();
        } catch {
          req.log.warn({ jobId: id }, 'content import source cleanup failed');
        }
      }
    }
  });

  server.get('/import/:jobId', { preHandler: edit }, async (req, reply) => {
    const params = parseOr400(ContentImportJobIdSchema, req.params, reply);
    if (!params) return reply;
    const d = await db.get();
    await expireZipPreviews(d, blob, clock(), req.log, params.jobId, req.admin!.userId);
    const [job] = await d.select().from(jobs).where(and(
      eq(jobs.id, params.jobId), eq(jobs.kind, 'import'), eq(jobs.createdBy, req.admin!.userId)
    ));
    if (!job) return reply.status(404).send({ error: 'not_found' });
    if (job.status === 'ready') return respond(ContentImportJobSchema, { status: job.status, result: (job.result as ImportPreview).result });
    return ContentImportJobSchema.parse({ status: job.status, error: job.error, result: job.result,
      detail: (job.result as { detail?: string } | null)?.detail });
  });

  server.post('/import/:jobId/accept', { preHandler: edit }, async (req, reply) => {
    const params = parseOr400(ContentImportJobIdSchema, req.params, reply);
    const body = params && parseOr400(ContentImportAcceptSchema, req.body, reply);
    if (!params || !body) return reply;
    try {
      const d = await db.get();
      const now = clock();
      await expireZipPreviews(d, blob, now, req.log, params.jobId, req.admin!.userId);
      const { accepted, deleteZip } = await acceptImport(d, params.jobId, req.admin!.userId, body.rows, now, {
        ...auditContext(req, params.jobId), action: 'content.import.accept', meta: { rows: body.rows },
      }, { blob, capBytes: config.CONTENT_BLOB_CAP_MB * 1024 ** 2 });
      if (deleteZip) {
        await blob.delete(importBlobKey(params.jobId, 'zip')).catch(() => {
          req.log.warn({ jobId: params.jobId }, 'content import source cleanup failed');
        });
      }
      return respond(ContentImportAcceptedSchema, accepted);
    } catch (err) {
      if (err instanceof ImportAcceptError) return reply.status(err.status).send({ error: err.code, row: err.row });
      if (err instanceof WorkflowError || err instanceof BlobError) return reply.status(err.statusCode).send({ error: err.code });
      if (err instanceof ImportReadError) return reply.status(409).send({ error: 'import_expired' });
      if (uniqueViolation(err)) return reply.status(409).send({ error: 'stale' });
      throw err;
    }
  });

  server.get<{ Params: { template: string } }>('/import/template/:template', { preHandler: edit }, async (req, reply) => {
    const { template } = req.params;
    const extension = extname(template);
    const kind = ContentImportTemplateSchema.safeParse(template.slice(0, template.length - extension.length));
    const format = ContentImportTableFormatSchema.safeParse(extension.slice(1));
    if (!kind.success || !format.success) return reply.status(404).send({ error: 'not_found' });
    return reply.type(contentTypes[format.data]).header('Content-Disposition', `attachment; filename="${template}"`)
      .send(await importTemplate(kind.data, format.data));
  });

  server.get('/export', { preHandler: edit }, async (req, reply) => {
    const query = parseOr400(ContentExportQuerySchema, req.query, reply);
    if (!query) return reply;
    const result = await exportContent(await db.get(), query);
    if (!result) return reply.status(404).send({ error: 'not_found' });
    return respond(ContentExportSchema, result);
  });
};
