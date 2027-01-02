import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AdminChatReportDeleteMessageResultSchema, AdminErrorCode, ChatLiftResponseSchema, ChatReportResolveRequestSchema, SignedUrlSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { AuditLog } from '../../services/audit/audit.js';
import { withAdminAudit } from '../../services/admin/audit.js';
import { signedBlobBaseUrl, type BlobUrlSigner } from '../../services/admin/signedUrl.js';
import { deleteReportedMessage, evidenceFile, loadChatReportDetail, markReviewing, resolveReport } from '../../services/chat/reports.js';
import { bestEffort, loadMessageRow, publishMessageFrame } from '../../services/chat/messages.js';
import { enforceRestrictionNow, invalidateAfterLift, liftRestrictions } from '../../services/chat/restrictions.js';
import type { Guard } from './feedback.js';

const IdParams = z.object({ id: z.guid() });
const FileParams = z.object({ id: z.guid(), fileId: z.guid() });
const UserParams = z.object({ userId: z.guid() });
class NoChange extends Error {}
const notFound = () => new GatewayError(404, 'not_found', 'Không có báo cáo này');

/**
 * Dự án 4, Task 17 — `/admin/v1/chat/*`: CHỈ xử lý báo cáo. Chủ app thấy snapshot trong báo cáo, KHÔNG có route duyệt cuộc trò chuyện
 * hay tin bất kỳ. Mọi route qua requireAdmin('owner') (token app không dùng được). Xem chi tiết/tệp và mọi thao tác ghi nhật ký
 * `admin_audit_log` trong cùng transaction. Chưa có step-up (chờ 5b): hành động nhạy cảm chỉ cần phiên TOTP hiện tại.
 */
export const adminChatReportRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard; signer: BlobUrlSigner | null }> = async (server, { db, bus, config, clock, audit, guard, signer, settings }) => {
  const meta = (req: FastifyRequest) => {
    const ctx = AuditLog.context(req);
    return { ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  };
  const actor = (req: FastifyRequest) => ({ actorUserId: req.admin!.userId, actorKind: 'user' as const, ...meta(req) });

  server.get('/chat/reports/:id', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const d = await db.get();
    await withAdminAudit(d, { ...actor(req), action: 'chat.report_view', targetType: 'chat_report', targetId: p.id }, async (tx) => {
      const detail = await loadChatReportDetail(tx, p.id, clock());
      if (!detail) throw notFound();
      await markReviewing(tx, p.id);
    });
    const detail = await loadChatReportDetail(d, p.id, clock());
    if (!detail) throw notFound();
    return detail;
  });

  server.get('/chat/reports/:id/files/:fileId/url', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(FileParams, req.params, reply);
    if (!p) return reply;
    if (!signer) return reply.status(503).send({ error: AdminErrorCode.adminDisabled });
    const d = await db.get();
    const entry = { ...actor(req), action: 'chat.report_view' as const, targetType: 'chat_report', targetId: p.id, meta: { fileId: p.fileId } as Record<string, unknown> };
    const signed = await withAdminAudit(d, entry, async (tx) => {
      const r = await evidenceFile(tx, p.id, p.fileId);
      if ('error' in r) {
        if (r.error === 'purged') throw new GatewayError(410, 'file_purged', 'Tệp đã được dọn');
        throw new GatewayError(404, 'not_found', 'Không có tệp này');
      }
      entry.meta.media = r.file.media;
      return signer.signBlobUrl(r.file.blobKey);
    });
    const base = signedBlobBaseUrl(config.PUBLIC_BASE_URL, req.protocol, req.headers.host);
    return respond(SignedUrlSchema, { url: base + signed.url, expiresAt: signed.expiresAt });
  });

  server.delete('/chat/reports/:id/message', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const d = await db.get();
    const messageId = await deleteReportedMessage(d, p.id, actor(req), clock());
    if (messageId) await bestEffort(async () => {
      const row = await loadMessageRow(d, messageId);
      // Khung thay thế cùng seq giữ tương thích với cả client cũ.
      if (row) await publishMessageFrame(d, bus, row, 'restore');
    });
    return respond(AdminChatReportDeleteMessageResultSchema, { deleted: Boolean(messageId) });
  });

  server.post('/chat/reports/:id/resolve', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const body = parseOr400(ChatReportResolveRequestSchema, req.body, reply);
    if (!body) return reply;
    if (body.note && body.note.length > (await settings.read()).effective.CHAT_REPORT_NOTE_MAX) {
      return reply.status(400).send({ error: 'invalid_request' });
    }
    const d = await db.get();
    const { restrictedUserId } = await resolveReport(d, actor(req), p.id, { action: body.action, note: body.note, until: body.until ? new Date(body.until) : null }, clock());
    // SAU commit: khóa có hiệu lực ngay ở REST/gọi (bỏ cache) và đóng mọi kết nối WS (4403)
    if (restrictedUserId) {
      enforceRestrictionNow(restrictedUserId, server.realtime);
      await server.calls.leaveAll(restrictedUserId);
    }
    const detail = await loadChatReportDetail(d, p.id, clock());
    if (!detail) throw notFound();
    return detail;
  });

  server.post('/chat/users/:userId/lift', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(UserParams, req.params, reply);
    if (!p) return reply;
    const d = await db.get();
    let lifted = 0;
    try {
      await withAdminAudit(d, { ...actor(req), action: 'chat.lift', targetType: 'user', targetId: p.userId }, async (tx) => {
        lifted = await liftRestrictions(tx, p.userId, clock());
        if (!lifted) throw new NoChange();
      });
    } catch (e) {
      if (!(e instanceof NoChange)) throw e;
    }
    invalidateAfterLift(p.userId);
    return respond(ChatLiftResponseSchema, { lifted });
  });
};
