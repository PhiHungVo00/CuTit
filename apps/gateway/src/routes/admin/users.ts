import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AdminUserLockRequestSchema, AdminUsersQuerySchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { decodeCursor } from '../../lib/cursor.js';
import { parseOr400 } from '../../lib/validate.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { AuditLog } from '../../services/audit/audit.js';
import { forgetAccessSessions } from '../../services/auth/accessSession.js';
import { withAdminAudit, type Tx } from '../../services/admin/audit.js';
import { listUsers, loadUserDetail, lockUser, unlockUser, type LockChange } from '../../services/admin/users.js';
import { enforceRestrictionNow, invalidateAfterLift } from '../../services/chat/restrictions.js';
import type { Guard } from './feedback.js';

const IdParams = z.object({ id: z.guid() });
const notFound = () => new GatewayError(404, 'not_found', 'Không có tài khoản này');
/** Không có gì đổi: rollback => không có dòng nhật ký thừa */
class NoChange extends Error {}

/**
 * S4.2 — `/admin/v1/users`: tìm, xem, khóa, mở khóa tài khoản NGƯỜI HỌC. Vai trò Hỗ trợ chỉ tìm và xem; khóa và mở khóa chỉ owner. Xem chi tiết, khóa và mở khóa ghi
 * `admin_audit_log` trong cùng transaction; lý do khóa nằm ở tài khoản, không chép vào nhật ký (nhật ký giữ 2 năm, kể cả sau khi xóa tài khoản).
 */
export const adminUserRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, clock, audit, pipeline, guard }) => {
  const entry = (req: FastifyRequest, action: 'user.view' | 'user.lock' | 'user.unlock', targetId: string) => {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, action, targetType: 'user', targetId, ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  };
  /** Trả false khi tài khoản đã ở đúng trạng thái (idempotent) */
  const change = async (req: FastifyRequest, action: 'user.lock' | 'user.unlock', id: string, run: (tx: Tx) => Promise<LockChange>): Promise<boolean> => {
    try {
      await withAdminAudit(await db.get(), entry(req, action, id), async (tx) => {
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
    return d;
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
    return withAdminAudit(await db.get(), entry(req, 'user.view', p.id), async (tx) => {
      const d = await loadUserDetail(tx, p.id, clock());
      if (!d) throw notFound();
      // Lý do khóa chat lấy từ ghi chú xử lý báo cáo, mà báo cáo chat chỉ chủ app được xem.
      if (d.chatRestriction && !req.admin!.roles.includes('owner')) d.chatRestriction.reason = '';
      return d;
    });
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
