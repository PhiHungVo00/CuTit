import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { AdminErrorCode, AdminProfileNoticeRequestSchema, AdminProfileRemovalRequestSchema, AdminUserLockRequestSchema, AdminUsersQuerySchema, SignedUrlSchema, type AdminUserDetail } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { schema } from '../../db/client.js';
import { decodeCursor } from '../../lib/cursor.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { AuditLog } from '../../services/audit/audit.js';
import { forgetAccessSessions } from '../../services/auth/accessSession.js';
import { withAdminAudit, type Tx } from '../../services/admin/audit.js';
import { signedBlobBaseUrl, type BlobUrlSigner } from '../../services/admin/signedUrl.js';
import { listUsers, loadUserDetail, lockUser, resetDisplayName, resetHandle, unlockUser, type LockChange } from '../../services/admin/users.js';
import { addProfileNotice } from '../../services/account/profileNotices.js';
import { deleteAvatar, findAvatar } from '../../services/blob/avatar.js';
import { enforceRestrictionNow, invalidateAfterLift } from '../../services/chat/restrictions.js';
import { invalidateChatEligibility } from '../../services/social/eligibility.js';
import type { Guard } from './feedback.js';

const IdParams = z.object({ id: z.guid() });
type UserAction = 'user.view' | 'user.lock' | 'user.unlock' | 'user.avatar_view' | 'user.avatar_remove' | 'user.name_reset' | 'user.handle_reset' | 'user.profile_notice';
const notFound = () => new GatewayError(404, 'not_found', 'Không có tài khoản này');
/** Không có gì đổi: rollback => không có dòng nhật ký thừa */
class NoChange extends Error {}

/**
 * S4.2 — `/admin/v1/users`: tìm, xem, khóa, mở khóa tài khoản NGƯỜI HỌC. Vai trò Hỗ trợ chỉ tìm và xem; khóa và mở khóa chỉ owner. Xem chi tiết, khóa và mở khóa ghi
 * `admin_audit_log` trong cùng transaction. Gỡ ảnh đại diện, đặt lại tên hiển thị: chỉ owner, cũng ghi nhật ký; lý do khóa nằm ở tài khoản, không chép vào nhật ký (nhật ký giữ 2 năm, kể cả sau khi xóa tài khoản).
 */
export const adminUserRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard; signer: BlobUrlSigner | null }> = async (server, { db, clock, audit, pipeline, guard, blob, signer, config }) => {
  const entry = (req: FastifyRequest, action: UserAction, targetId: string) => {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, action, targetType: 'user', targetId, ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  };
  const lockRow = async (tx: Tx, id: string) => (await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, id)).for('update')).length > 0;
  /** Trả false khi tài khoản đã ở đúng trạng thái (idempotent) */
  const change = async (req: FastifyRequest, action: UserAction, id: string, run: (tx: Tx) => Promise<LockChange>, meta?: Record<string, unknown>): Promise<boolean> => {
    try {
      await withAdminAudit(await db.get(), { ...entry(req, action, id), ...(meta ? { meta } : {}) }, async (tx) => {
        const r = await run(tx);
        if (r === 'not_found') throw notFound();
        if (r === 'unchanged') throw new NoChange();
      });
      return true;
    } catch (e) {
      if (e instanceof NoChange) return false;
      throw e;
    }
  };
  const detail = async (id: string) => {
    const d = await loadUserDetail(await db.get(), id, clock());
    if (!d) throw notFound();
    return withAvatar(d);
  };
  /** Hỏi kho tệp NGOÀI transaction; kho lỗi thì vẫn xem được tài khoản, chỉ thiếu phần ảnh */
  const withAvatar = async (d: AdminUserDetail): Promise<AdminUserDetail> => {
    try {
      return { ...d, hasAvatar: (await findAvatar(blob, d.id)) !== null };
    } catch {
      return d;
    }
  };

  server.get('/users', { preHandler: guard('support') }, async (req, reply) => {
    const q = parseOr400(AdminUsersQuerySchema, req.query, reply);
    if (!q) return reply;
    const cursor = q.cursor ? decodeCursor(q.cursor) : null;
    if (q.cursor && !cursor) return reply.status(400).send({ error: 'invalid_request', message: 'cursor không hợp lệ' });
    return listUsers(await db.get(), q, cursor, clock());
  });

  server.get('/users/:id', { preHandler: guard('support') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const seen = await withAdminAudit(await db.get(), entry(req, 'user.view', p.id), async (tx) => {
      const d = await loadUserDetail(tx, p.id, clock());
      if (!d) throw notFound();
      // Lý do khóa chat lấy từ ghi chú xử lý báo cáo, mà báo cáo chat chỉ chủ app được xem.
      if (d.chatRestriction && !req.admin!.roles.includes('owner')) d.chatRestriction.reason = '';
      return d;
    });
    return withAvatar(seen);
  });

  // Ảnh do người học tự tải lên: chỉ owner xem để xử lý báo cáo, mỗi lần xem ghi một dòng nhật ký
  server.get('/users/:id/avatar/url', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    if (!signer) return reply.status(503).send({ error: AdminErrorCode.adminDisabled });
    const key = await findAvatar(blob, p.id);
    if (!key) throw new GatewayError(404, 'not_found', 'Tài khoản này không có ảnh đại diện');
    const signed = await withAdminAudit(await db.get(), entry(req, 'user.avatar_view', p.id), async () => signer.signBlobUrl(key));
    const base = signedBlobBaseUrl(config.PUBLIC_BASE_URL, req.protocol, req.headers.host);
    return respond(SignedUrlSchema, { url: base + signed.url, expiresAt: signed.expiresAt });
  });

  // Lời nhắc: người học tự đổi, không bị chặn gì trong lúc chờ
  server.post('/users/:id/profile-notice', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const body = parseOr400(AdminProfileNoticeRequestSchema, req.body, reply);
    if (!body) return reply;
    await change(req, 'user.profile_notice', p.id, async (tx) => {
      if (!(await lockRow(tx, p.id))) return 'not_found';
      await addProfileNotice(tx, p.id, { ...body, kind: 'change' }, clock());
      return 'changed';
    }, body);
    return detail(p.id);
  });

  server.post('/users/:id/avatar/remove', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const body = parseOr400(AdminProfileRemovalRequestSchema, req.body ?? {}, reply);
    if (!body) return reply;
    // Khóa dòng người dùng trước như lúc họ tự đổi ảnh (routes/meAvatar.ts), để hai bên không ghi chen nhau
    await change(req, 'user.avatar_remove', p.id, async (tx) => {
      if (!(await lockRow(tx, p.id))) return 'not_found';
      const chibi = await tx.delete(schema.profileChibis).where(eq(schema.profileChibis.userId, p.id)).returning({ id: schema.profileChibis.userId });
      if (!chibi.length && !(await findAvatar(blob, p.id))) return 'unchanged';
      await addProfileNotice(tx, p.id, { target: 'avatar', kind: 'removed', reason: body.reason }, clock());
      await deleteAvatar(blob, p.id);
      return 'changed';
    }, body);
    return detail(p.id);
  });

  server.post('/users/:id/name/reset', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const body = parseOr400(AdminProfileRemovalRequestSchema, req.body ?? {}, reply);
    if (!body) return reply;
    await change(req, 'user.name_reset', p.id, async (tx) => {
      const r = await resetDisplayName(tx, p.id, clock());
      if (r === 'changed') await addProfileNotice(tx, p.id, { target: 'name', kind: 'removed', reason: body.reason }, clock());
      return r;
    }, body);
    return detail(p.id);
  });

  server.post('/users/:id/handle/reset', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    if (await change(req, 'user.handle_reset', p.id, (tx) => resetHandle(tx, p.id, clock()))) {
      invalidateChatEligibility(p.id);
    }
    return detail(p.id);
  });

  server.post('/users/:id/lock', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const body = parseOr400(AdminUserLockRequestSchema, req.body, reply);
    if (!body) return reply;
    await change(req, 'user.lock', p.id, (tx) => lockUser(tx, p.id, req.admin!.userId, body.reason, clock()));
    // SAU commit, kể cả khi đã khóa từ trước (lần trước có thể dừng giữa chừng): hiệu lực ngay ở REST, WebSocket, cuộc gọi, thông báo đẩy
    pipeline.forgetUser(p.id);
    forgetAccessSessions(await db.get(), p.id);
    enforceRestrictionNow(p.id, server.realtime);
    await server.calls.leaveAll(p.id).catch((err: unknown) => req.log.warn({ err }, 'lock: không rời được cuộc gọi'));
    await server.sessions.dropPushTokens(p.id);
    return detail(p.id);
  });

  server.post('/users/:id/unlock', { preHandler: guard('owner') }, async (req, reply) => {
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    await change(req, 'user.unlock', p.id, (tx) => unlockUser(tx, p.id));
    pipeline.forgetUser(p.id);
    forgetAccessSessions(await db.get(), p.id);
    invalidateAfterLift(p.id);
    return detail(p.id);
  });
};
