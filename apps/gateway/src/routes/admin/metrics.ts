import type { FastifyPluginAsync } from 'fastify';
import { AdminHealthProbeSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { respond } from '../../lib/validate.js';
import { loadMetrics } from '../../services/admin/metrics.js';
import type { Guard } from './feedback.js';

/** `GET /admin/v1/metrics`: số liệu gộp, chỉ chủ app. Không ghi nhật ký vì không chạm dữ liệu của riêng ai. */
export const adminMetricsRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, settings, clock, guard }) => {
  server.get('/metrics', { preHandler: guard('owner') }, async () => loadMetrics(await db.get(), (await settings.read()).effective, clock()));
  // Dùng cùng kết quả và bộ nhớ đệm với /healthz/db; yêu cầu quyền owner như route /metrics.
  server.get('/metrics/health', { preHandler: guard('owner') }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    const probe = await server.inject({ method: 'GET', url: '/healthz/db' });
    return respond(AdminHealthProbeSchema, {
      gateway: 'healthy', database: probe.statusCode === 200 ? 'healthy' : 'db_unavailable', timestamp: clock().toISOString()
    });
  });
};
