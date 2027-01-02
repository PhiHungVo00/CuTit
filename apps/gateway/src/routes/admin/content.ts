import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { maskContacts } from '../../lib/logRedact.js';
import {
  AuthoringContentCreateRequestSchema as ContentCreateRequestSchema,
  ContentIdParamsSchema,
  AuthoringContentItemDetailSchema as ContentItemDetailSchema,
  AuthoringContentItemsQuerySchema as ContentItemsQuerySchema,
  AuthoringContentItemsResponseSchema as ContentItemsResponseSchema,
  ContentBaseHashRequestSchema,
  ContentItemRejectRequestSchema,
  ContentUpdateRequestSchema,
  FluentMediaRequestSchema,
  FluentSearchQuerySchema,
  FluentSearchResponseSchema,
  UploadMediaFieldsSchema,
  PublishFailureSchema,
  PublishResultSchema,
  ReleaseHistorySchema,
  ReleasePreviewSchema,
  RollbackParamsSchema,
  RollbackResultSchema,
  type AuditAction,
  type AuthoringContentEntry as ContentEntry
} from '@vietlearning/contracts/api';
import {
  ContentDeleteRequestSchema, ContentDeleteResultSchema, ContentDeletionStatusSchema, LessonDeleteParamsSchema,
  type AuthoringContentKind as ContentKind,
} from '@vietlearning/contracts/course';
import type { RouteDeps } from '../../app.js';
import type { EntryRow } from '../../services/content/repo.js';
import { listCurrent } from '../../services/content/repo.js';
import { previewRelease, publish, rollback } from '../../services/content/publish.js';
import { lockContentStorage } from '../../services/content/limits.js';
import { IMAGE_FILE_RE, fluentImage, normalizeImage, readMediaFile, searchFluent, storeImage, type ImageDraft } from '../../services/content/images.js';
import { CONTENT_LIMITS } from '../../services/content/limits.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { multipartParts, MULTIPART_OVERHEAD_BYTES } from '../../lib/multipartBody.js';
import { AuditLog } from '../../services/audit/audit.js';
import { insertAdminAudit, withAdminAudit } from '../../services/admin/audit.js';
import { hasRole } from '../../services/admin/roles.js';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { schema } from '../../db/client.js';
import {
  WorkflowError, approveItem, createItem, deleteUnreleasedItem, deleteUnreleasedLesson, deletionStatus,
  deprecateItem, entryHash, labelOf, matches, rejectItem, restoreItem, revisions, submitItem, updateItem
} from '../../services/content/workflow.js';
import type { Guard } from './feedback.js';
import { adminContentAudioRoutes } from './contentAudio.js';

const short = (id: string | null) => (id ? id.slice(0, 8) : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toEntry(r: EntryRow): ContentEntry {
  return {
    id: r.id,
    kind: r.kind as ContentKind,
    rev: r.rev,
    status: r.status,
    origin: r.origin,
    hash: entryHash(r),
    doc: r.doc,
    editedByShort: short(r.editedBy),
    editedAt: r.editedAt.toISOString(),
    reviewedByShort: short(r.reviewedBy),
    reviewedAt: iso(r.reviewedAt),
    rejectReason: r.rejectReason,
    deprecated: r.deprecated
  };
}

/**
 * Soạn và duyệt nội dung (`/admin/v1/content`). Vai trò: `EDIT` = editor hoặc reviewer (reviewer cũng được soạn, spec 5.3);
 * duyệt/từ chối/ngừng dùng chỉ reviewer (owner qua mọi vai trò). Mọi thao tác ghi `admin_audit_log` cùng transaction.
 */
export const adminContentRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, deps) => {
  // Bỏ `prefix` (đã là /content ở plugin cha): chuyển tiếp sẽ nhân đôi thành /content/content/audio.
  const { prefix: _prefix, ...audioDeps } = deps as typeof deps & { prefix?: string };
  void _prefix;
  await server.register(adminContentAudioRoutes, audioDeps);
  const { db, clock, audit, blob, config, guard } = deps;
  const EDIT = guard(['editor', 'reviewer']);
  const REVIEW = guard('reviewer');
  const actor = (req: FastifyRequest) => {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  };
  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof WorkflowError) return reply.status(err.statusCode).send({ error: err.code, ...err.extra });
    throw err;
  };
  const canWriteKind = (req: FastifyRequest, kind: string) =>
    kind !== 'app_page' || hasRole(req.admin!.roles, 'owner');
  const params = (req: FastifyRequest, reply: FastifyReply) => parseOr400(ContentIdParamsSchema, req.params, reply);

  server.get('/fluent', { preHandler: EDIT }, async (req, reply) => {
    const query = parseOr400(FluentSearchQuerySchema, req.query, reply);
    if (!query) return reply;
    return respond(FluentSearchResponseSchema, { items: await searchFluent(query.q) });
  });

  server.post('/media/fluent', { preHandler: EDIT }, async (req, reply) => {
    const body = parseOr400(FluentMediaRequestSchema, req.body, reply);
    if (!body) return reply;
    try {
      const { fluentName, ...alt } = body;
      const { bytes, doc } = await fluentImage(fluentName, alt);
      return await saveImage(req, bytes, 'svg', doc);
    } catch (err) {
      return fail(reply, err);
    }
  });

  server.post('/media/upload', { preHandler: EDIT }, async (req, reply) => {
    if (!req.isMultipart()) return reply.status(415).send({ error: 'unsupported_image' });
    try {
      const fields: Record<string, unknown> = Object.create(null);
      let bytes: Buffer | undefined;
      // Busboy báo truncate khi chạm đúng giới hạn. Chừa một byte để chấp nhận đúng 5 MiB.
      for await (const part of multipartParts(req, reply, CONTENT_LIMITS.imageBytes + MULTIPART_OVERHEAD_BYTES, {
        limits: { fileSize: CONTENT_LIMITS.imageBytes + 1, files: 1, fields: 2, parts: 4 }
      })) {
        if (part.type === 'file') {
          const file = await part.toBuffer();
          if (part.fieldname === 'file') bytes = file;
        } else {
          if (part.valueTruncated || part.fieldnameTruncated || Object.hasOwn(fields, part.fieldname)) {
            throw new WorkflowError(422, 'invalid_image_fields');
          }
          fields[part.fieldname] = part.value;
        }
      }
      const parsed = UploadMediaFieldsSchema.safeParse(fields);
      if (!bytes || !parsed.success) throw new WorkflowError(422, 'invalid_image_fields');
      return await saveImage(req, await normalizeImage(bytes), 'webp', { ...parsed.data, kind: 'image', source: 'other' });
    } catch (err) {
      const errors = server.multipartErrors;
      if (err instanceof errors.RequestFileTooLargeError) return reply.status(413).send({ error: 'image_too_large' });
      if (err instanceof errors.FilesLimitError || err instanceof errors.FieldsLimitError || err instanceof errors.PartsLimitError) {
        return reply.status(422).send({ error: 'invalid_image_fields' });
      }
      return fail(reply, err);
    }
  });

  // Xem trước tranh cần phiên quản trị (tranh chưa phát hành không tải được qua /media/:file công khai).
  server.get('/media/:file', { preHandler: EDIT }, async (req, reply) => {
    const file = (req.params as { file?: string }).file ?? '';
    if (!IMAGE_FILE_RE.test(file)) return reply.status(404).send({ error: 'not_found' });
    const object = await blob.get(`content/media/${file}`);
    const bytes = object?.stream ?? await readMediaFile(config.MEDIA_DIR, file);
    if (!bytes) return reply.status(404).send({ error: 'not_found' });
    if (file.endsWith('.svg')) reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
    if (object) reply.header('content-length', object.bytes);
    return reply
      .type(file.endsWith('.svg') ? 'image/svg+xml' : 'image/webp')
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'no-store')
      .send(bytes);
  });

  async function saveImage(req: FastifyRequest, bytes: Buffer, ext: 'svg' | 'webp', doc: ImageDraft) {
    const d = await db.get();
    const row = await d.transaction(async (tx) => {
      await lockContentStorage(tx);
      // Cấp mã tranh và kiểm dung lượng theo thứ tự giữa các yêu cầu trên cùng DB.
      await tx.select().from(schema.contentIdSeq).where(eq(schema.contentIdSeq.kind, 'media')).for('update');
      const file = await storeImage(blob, bytes, ext, config.CONTENT_BLOB_CAP_MB * 1024 * 1024);
      const created = await createItem(tx as never, {
        kind: 'media', doc: { ...doc, file }, actorUserId: req.admin!.userId, now: clock(),
        blob, mediaDir: config.MEDIA_DIR,
      });
      await audit_(tx, req, 'content.create', 'media', created.id, { rev: created.rev, status: created.status, source: doc.source });
      return created;
    });
    const entry = toEntry(row);
    return respond(ContentItemDetailSchema, { current: entry, approved: entry, revisions: [entry] });
  }

  server.get('/release/preview', { preHandler: REVIEW }, async () =>
    respond(ReleasePreviewSchema, await previewRelease(await db.get(), { blob, mediaDir: config.MEDIA_DIR })));

  server.post('/release', { preHandler: REVIEW }, async (req, reply) => {
    const context = actor(req);
    const result = await publish(await db.get(), blob, {
      actorUserId: context.actorUserId, now: clock(),
      canPublishAppPages: hasRole(req.admin!.roles, 'owner'),
      mediaDir: config.MEDIA_DIR,
      audit: { ...context, action: 'content.publish', targetType: 'content_release' }
    });
    if (!result.ok) {
      if ('forbidden' in result) return reply.status(403).send({ error: 'forbidden' });
      return reply.status(422).send(respond(PublishFailureSchema, { error: 'publish_blocked', errors: result.errors }));
    }
    return respond(PublishResultSchema, result);
  });

  server.get('/releases', { preHandler: REVIEW }, async () => {
    const t = schema.contentReleases;
    const d = await db.get();
    const rows = await d.select({
      version: t.version, publishedAt: t.publishedAt, publishedBy: t.publishedBy, rolledBackFrom: t.rolledBackFrom
    }).from(t).orderBy(desc(t.version));
    return respond(ReleaseHistorySchema, {
      items: rows.map(({ publishedBy, publishedAt, ...row }) => ({
        ...row, publishedByShort: short(publishedBy), publishedAt: publishedAt.toISOString()
      }))
    });
  });

  server.post('/releases/:version/rollback', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(RollbackParamsSchema, req.params, reply);
    if (!p) return reply;
    const context = actor(req);
    const result = await rollback(await db.get(), blob, p.version, {
      actorUserId: context.actorUserId, now: clock(),
      audit: { ...context, action: 'content.rollback', targetType: 'content_release', meta: { version: p.version } }
    });
    if (!result.ok) return reply.status(404).send({ error: result.error });
    return respond(RollbackResultSchema, result);
  });

  server.get('/items', { preHandler: EDIT }, async (req, reply) => {
    const q = parseOr400(ContentItemsQuerySchema, req.query, reply);
    if (!q) return reply;
    const d = await db.get();
    let rows = await listCurrent(d, q.kind);
    if (q.status) rows = rows.filter((r) => r.status === q.status);
    if (q.origin) rows = rows.filter((r) => r.origin === q.origin);
    if (q.q) rows = rows.filter((r) => matches(r, q.q!));
    const page = rows.slice(q.offset, q.offset + q.limit);
    const hasApproved = await approvedSet(d, page.map((r) => r.id));
    return respond(ContentItemsResponseSchema, {
      total: rows.length,
      items: page.map((r) => ({
        id: r.id,
        kind: r.kind as ContentKind,
        rev: r.rev,
        status: r.status,
        origin: r.origin,
        label: labelOf(r.id, r.doc),
        editedAt: r.editedAt.toISOString(),
        deprecated: r.deprecated,
        hasApproved: hasApproved.has(r.id)
      }))
    });
  });

  server.get('/items/:id', { preHandler: EDIT }, async (req, reply) => {
    const p = params(req, reply);
    if (!p) return reply;
    const rows = await revisions(await db.get(), p.id);
    if (!rows.length) return reply.status(404).send({ error: 'not_found' });
    const current = (await listCurrent(await db.get())).find((r) => r.id === p.id) ?? rows[0];
    const approved = rows.find((r) => r.status === 'approved');
    return respond(ContentItemDetailSchema, {
      current: toEntry(current),
      approved: approved ? toEntry(approved) : null,
      revisions: rows.map(toEntry)
    });
  });

  server.post('/items', { preHandler: EDIT }, async (req, reply) => {
    const body = parseOr400(ContentCreateRequestSchema, req.body, reply);
    if (!body) return reply;
    if (!canWriteKind(req, body.kind)) return reply.status(403).send({ error: 'forbidden' });
    const d = await db.get();
    try {
      // cấp mã + ghi nhật ký cùng transaction: lỗi ở đâu cũng không còn dòng thừa
      const row = await d.transaction(async (tx) => {
        const created = await createItem(tx as never, { kind: body.kind, doc: body.doc, actorUserId: req.admin!.userId, now: clock(), blob, mediaDir: config.MEDIA_DIR });
        await audit_(tx, req, 'content.create', body.kind, created.id, { rev: created.rev, status: created.status });
        return created;
      });
      const entry = toEntry(row);
      return respond(ContentItemDetailSchema, { current: entry, approved: row.status === 'approved' ? entry : null, revisions: [entry] });
    } catch (err) {
      return fail(reply, err);
    }
  });

  server.put('/items/:id', { preHandler: EDIT }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentUpdateRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return write(req, reply, 'content.update', p.id, (tx) => updateItem(tx, p.id, {
      doc: body.doc, baseRev: body.baseRev, baseHash: body.baseHash, actorUserId: req.admin!.userId, now: clock(),
      blob, mediaDir: config.MEDIA_DIR,
    }));
  });

  server.post('/items/:id/submit', { preHandler: EDIT }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentBaseHashRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return write(req, reply, 'content.submit', p.id, (tx) => submitItem(tx, p.id, req.admin!.userId, clock(), body.baseHash));
  });

  server.post('/items/:id/approve', { preHandler: REVIEW }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentBaseHashRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return write(req, reply, 'content.approve', p.id, (tx) => approveItem(tx, p.id, req.admin!.userId, clock(), body.baseHash, { blob, mediaDir: config.MEDIA_DIR }, hasRole(req.admin!.roles, 'owner')));
  });

  server.post('/items/:id/reject', { preHandler: REVIEW }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentItemRejectRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return write(req, reply, 'content.reject', p.id, (tx) => rejectItem(tx, p.id, req.admin!.userId, body.reason, clock(), body.baseHash), { reason: maskContacts(body.reason) });
  });

  server.get('/items/:id/deletion', { preHandler: REVIEW }, async (req, reply) => {
    const p = params(req, reply);
    if (!p) return reply;
    try {
      return respond(ContentDeletionStatusSchema, await deletionStatus(await db.get(), p.id));
    } catch (err) {
      return fail(reply, err);
    }
  });

  server.delete('/items/:id', { preHandler: REVIEW }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentDeleteRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return erase(req, reply, p.id, undefined, (tx) => deleteUnreleasedItem(tx, p.id, body.baseHash));
  });

  server.delete('/items/:id/lessons/:lessonId', { preHandler: REVIEW }, async (req, reply) => {
    const p = parseOr400(LessonDeleteParamsSchema, req.params, reply);
    const body = p && parseOr400(ContentDeleteRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return erase(req, reply, p.id, p.lessonId, (tx) => deleteUnreleasedLesson(tx, p.id, p.lessonId, body.baseHash));
  });

  server.post('/items/:id/deprecate', { preHandler: REVIEW }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentBaseHashRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    const d = await db.get();
    try {
      const entry = await auditEntry(req, 'content.deprecate', p.id);
      const res = await withAdminAudit(d, entry, async (tx) => {
        const result = await deprecateItem(tx, p.id, body.baseHash);
        entry.action = result.removed ? 'content.delete' : 'content.deprecate';
        entry.meta = result.removed
          ? { removed: true, label: result.label, doc: result.doc }
          : { removed: false };
        return result;
      });
      return res.removed ? { removed: true } : { removed: false, entry: toEntry(res.row) };
    } catch (err) {
      return fail(reply, err);
    }
  });

  server.post('/items/:id/restore', { preHandler: REVIEW }, async (req, reply) => {
    const p = params(req, reply);
    const body = p && parseOr400(ContentBaseHashRequestSchema, req.body, reply);
    if (!p || !body) return reply;
    return write(req, reply, 'content.restore', p.id, (tx) => restoreItem(tx, p.id, body.baseHash));
  });

  // --- phụ ---
  async function erase(req: FastifyRequest, reply: FastifyReply, id: string, lessonId: string | undefined,
    remove: (tx: Parameters<Parameters<Awaited<ReturnType<typeof db.get>>['transaction']>[0]>[0]) => Promise<{ label: string; doc: unknown }>) {
    try {
      const entry = await auditEntry(req, 'content.delete', id, { removed: true, ...(lessonId ? { lessonId } : {}) });
      await withAdminAudit(await db.get(), entry, async (tx) => {
        const removed = await remove(tx);
        entry.meta = { ...entry.meta, label: removed.label, doc: removed.doc };
      });
      return respond(ContentDeleteResultSchema, { removed: true });
    } catch (err) {
      return fail(reply, err);
    }
  }

  async function approvedSet(d: Awaited<ReturnType<typeof db.get>>, ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await d
      .select({ id: schema.contentEntries.id })
      .from(schema.contentEntries)
      .where(and(inArray(schema.contentEntries.id, ids), eq(schema.contentEntries.status, 'approved')));
    return new Set(rows.map((r) => r.id));
  }

  async function auditEntry(req: FastifyRequest, action: AuditAction, id: string, meta: Record<string, unknown> = {}) {
    const d = await db.get();
    const rows = await revisions(d, id);
    if (!rows.length) throw new WorkflowError(404, 'not_found');
    // Gửi duyệt/duyệt/từ chối không đổi chữ: giữ luật hai người của kho bài (chủ app sửa, người duyệt khác duyệt).
    // Sửa trang app và phát hành thì chỉ chủ app.
    if (!['content.submit', 'content.approve', 'content.reject'].includes(action) && !canWriteKind(req, rows[0].kind)) throw new WorkflowError(403, 'forbidden');
    return { ...actor(req), action, targetType: rows[0].kind, targetId: id, meta };
  }

  /** Chạy một bước luồng trong transaction kèm một dòng nhật ký, trả mục sau khi đổi. */
  async function write(
    req: FastifyRequest,
    reply: FastifyReply,
    action: AuditAction,
    id: string,
    fn: (tx: Parameters<Parameters<Awaited<ReturnType<typeof db.get>>['transaction']>[0]>[0]) => Promise<EntryRow>,
    meta: Record<string, unknown> = {}
  ) {
    const d = await db.get();
    try {
      const entry = await auditEntry(req, action, id, meta);
      const row = await withAdminAudit(d, entry, async (tx) => {
        const r = await fn(tx);
        entry.meta = { ...meta, rev: r.rev, status: r.status };
        return r;
      });
      const rows = await revisions(d, id);
      const approved = rows.find((r) => r.status === 'approved');
      return respond(ContentItemDetailSchema, { current: toEntry(row), approved: approved ? toEntry(approved) : null, revisions: rows.map(toEntry) });
    } catch (err) {
      return fail(reply, err);
    }
  }

  async function audit_(tx: Parameters<Parameters<Awaited<ReturnType<typeof db.get>>['transaction']>[0]>[0], req: FastifyRequest, action: AuditAction, kind: string, id: string, meta: Record<string, unknown>) {
    await insertAdminAudit(tx, { ...actor(req), action, targetType: kind, targetId: id, meta });
  }
};
