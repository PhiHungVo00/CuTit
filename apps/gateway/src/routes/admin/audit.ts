import type { FastifyPluginAsync } from 'fastify';
import { AdminAuditQuerySchema, AuditListResponseSchema, type AuditEntry } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { enrichAdminAuditRows, listAdminAudit } from '../../services/admin/audit.js';
import type { Guard } from './feedback.js';

function utcDay(date: string, addDays = 0): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + addDays));
}

/** `GET /admin/v1/audit` — nhật ký quản trị, mới nhất lên đầu, lọc theo loại thao tác, người làm và khoảng ngày UTC. Chỉ owner. */
export const adminAuditRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, guard }) => {
  server.get('/audit', { preHandler: guard('owner') }, async (req, reply) => {
    const q = parseOr400(AdminAuditQuerySchema, req.query, reply);
    if (!q) return reply;
    const d = await db.get();
    const rows = await listAdminAudit(d, q.limit + 1, q.cursor ? Number(q.cursor) : undefined, {
      action: q.action,
      actor: q.actor,
      from: q.from ? utcDay(q.from) : undefined,
      toBefore: q.to ? utcDay(q.to, 1) : undefined
    });
    const page = await enrichAdminAuditRows(d, rows.slice(0, q.limit));
    return respond(AuditListResponseSchema, {
      items: page.map((r) => ({
        id: r.id,
        at: r.createdAt.toISOString(),
        actorKind: r.actorKind,
        actorUserIdShort: r.actorUserId ? r.actorUserId.slice(0, 8) : null,
        actorUsername: r.actorUsername,
        action: r.action as AuditEntry['action'],
        targetType: r.targetType,
        // targetId của người dùng / tài khoản quản trị cũng rút gọn như actor (cùng quy ước userIdShort)
        targetId: (r.targetType === 'user' || r.targetType === 'admin_account') && r.targetId ? r.targetId.slice(0, 8) : r.targetId,
        targetName: r.targetName,
        // ipHash/userAgent KHÔNG trả ra (dữ liệu điều tra, không cần cho màn hình)
        meta: r.meta ?? {}
      })),
      nextCursor: rows.length > q.limit ? String(page[page.length - 1]!.id) : null
    });
  });
};
