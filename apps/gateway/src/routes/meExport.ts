import type { FastifyPluginAsync } from 'fastify';
import { ACCOUNT_EXPORT_PATH, ACCOUNT_EXPORT_PER_HOUR, AccountExportSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { exportAccount } from '../services/account/export.js';
import { AuditLog } from '../services/audit/audit.js';

/** S4.1 — người học tải dữ liệu của CHÍNH mình (userId từ token). Mở cả khi tài khoản đang chờ xóa hoặc bị khóa. */
export const meExportRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, audit, clock }) => {
  server.get(ACCOUNT_EXPORT_PATH, { config: { rateLimit: { max: ACCOUNT_EXPORT_PER_HOUR, timeWindow: '1 hour' } } }, async (req, reply) => {
    const userId = requireUserId(req);
    const now = clock();
    const file = await exportAccount(await db.get(), userId, now);
    if (!file) return reply.status(401).send({ error: 'account_deleted' });
    audit.record('account.exported', { outcome: 'success', userId, ctx: AuditLog.context(req) });
    return reply
      .header('cache-control', 'no-store')
      .header('content-disposition', `attachment; filename="becutit-du-lieu-${now.toISOString().slice(0, 10)}.json"`)
      .type('application/json; charset=utf-8')
      .send(respond(AccountExportSchema, file));
  });
};
