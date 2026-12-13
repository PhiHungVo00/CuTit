import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  ContentExportQuerySchema, ContentExportSchema, ContentImportAcceptedSchema, ContentImportAcceptSchema,
  ContentImportJobIdSchema, ContentImportJobSchema,
} from '@vietlearning/contracts/api/content-import';
import type { RouteDeps } from '../../app.js';
import { schema } from '../../db/client.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { withAdminAudit } from '../../services/admin/audit.js';
import { AuditLog } from '../../services/audit/audit.js';
import { BlobTooLargeError } from '../../services/blob/BlobStore.js';
import { CONTENT_LIMITS } from '../../services/content/limits.js';
import { acceptImport, ImportAcceptError } from '../../services/content/import/accept.js';
import { exportContent } from '../../services/content/import/export.js';
import { jsonReader } from '../../services/content/import/json.js';
import { importBlobKey, type ImportPreview } from '../../services/content/import/types.js';
import type { Guard } from './feedback.js';

const jobs = schema.contentJobs;

export const adminContentImportRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, audit, blob, guard, clock }) => {
  const edit = guard(['editor', 'reviewer']);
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
    const key = importBlobKey(id);
    let stored = false;
    let queued = false;
    try {
      const parts = req.parts({
        throwFileSizeLimit: false,
        limits: { fileSize: CONTENT_LIMITS.importFileBytes + 1, files: 1, fields: 0, parts: 2 },
      } as Parameters<typeof req.parts>[0]);
      for await (const part of parts) {
        if (part.type !== 'file' || part.fieldname !== 'file') {
          if (part.type === 'file') part.file.resume();
          return reply.status(400).send({ error: 'invalid_request' });
        }
        if (!jsonReader.formats.includes(extname(part.filename).slice(1).toLowerCase())) {
          part.file.resume();
          return reply.status(415).send({ error: 'import_unsupported_format' });
        }
        await blob.put(key, part.file, { contentType: 'application/json', maxBytes: CONTENT_LIMITS.importFileBytes });
        stored = true;
        if (part.file.truncated) throw new BlobTooLargeError(CONTENT_LIMITS.importFileBytes);
      }
      if (!stored) return reply.status(400).send({ error: 'invalid_request' });

      const now = clock();
      await withAdminAudit(await db.get(), { ...auditContext(req, id), action: 'content.import.queue' }, async (tx) => {
        await tx.insert(jobs).values({
          id, kind: 'import', status: 'queued', payload: { format: 'json' },
          createdBy: req.admin!.userId, createdAt: now, updatedAt: now,
        });
      });
      queued = true;
      return reply.status(202).send(respond(ContentImportJobIdSchema, { jobId: id }));
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (err instanceof BlobTooLargeError || code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.status(413).send({ error: 'file_too_large' });
      }
      if (code && ['FST_PARTS_LIMIT', 'FST_FILES_LIMIT', 'FST_FIELDS_LIMIT'].includes(code)) {
        return reply.status(400).send({ error: 'invalid_request' });
      }
      throw err;
    } finally {
      if (stored && !queued) await blob.delete(key).catch(() => req.log.warn({ jobId: id }, 'content import source cleanup failed'));
    }
  });

  server.get('/import/:jobId', { preHandler: edit }, async (req, reply) => {
    const params = parseOr400(ContentImportJobIdSchema, req.params, reply);
    if (!params) return reply;
    const [job] = await (await db.get()).select().from(jobs).where(and(
      eq(jobs.id, params.jobId), eq(jobs.kind, 'import'), eq(jobs.createdBy, req.admin!.userId)
    ));
    if (!job) return reply.status(404).send({ error: 'not_found' });
    if (job.status === 'ready') return respond(ContentImportJobSchema, { status: job.status, result: (job.result as ImportPreview).result });
    return ContentImportJobSchema.parse({ status: job.status, error: job.error, result: job.result });
  });

  server.post('/import/:jobId/accept', { preHandler: edit }, async (req, reply) => {
    const params = parseOr400(ContentImportJobIdSchema, req.params, reply);
    const body = params && parseOr400(ContentImportAcceptSchema, req.body, reply);
    if (!params || !body) return reply;
    try {
      const result = await acceptImport(await db.get(), params.jobId, req.admin!.userId, body.rows, clock(), {
        ...auditContext(req, params.jobId), action: 'content.import.accept', meta: { rows: body.rows },
      });
      return respond(ContentImportAcceptedSchema, result);
    } catch (err) {
      if (err instanceof ImportAcceptError) return reply.status(err.status).send({ error: err.code, row: err.row });
      if ((err as { code?: string })?.code === '23505') return reply.status(409).send({ error: 'stale' });
      throw err;
    }
  });

  server.get('/export', { preHandler: edit }, async (req, reply) => {
    const query = parseOr400(ContentExportQuerySchema, req.query, reply);
    if (!query) return reply;
    const result = await exportContent(await db.get(), query);
    if (!result) return reply.status(404).send({ error: 'not_found' });
    return respond(ContentExportSchema, result);
  });
};
