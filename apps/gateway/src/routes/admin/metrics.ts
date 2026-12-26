import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from '../../app.js';
import { loadMetrics } from '../../services/admin/metrics.js';
import type { Guard } from './feedback.js';

/** `GET /admin/v1/metrics`: số liệu gộp, chỉ chủ app. Không ghi nhật ký vì không chạm dữ liệu của riêng ai. */
export const adminMetricsRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, settings, clock, guard }) => {
  server.get('/metrics', { preHandler: guard('owner') }, async () => loadMetrics(await db.get(), (await settings.read()).effective, clock()));
};
