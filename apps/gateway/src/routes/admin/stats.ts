import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from '../../app.js';
import { loadAdminStats } from '../../services/admin/stats.js';
import type { Guard } from './feedback.js';

type StatsDeps = Pick<RouteDeps, 'db' | 'blob' | 'config' | 'settings' | 'clock'> & { guard: Guard };

export const adminStatsRoutes: FastifyPluginAsync<StatsDeps> = async (server, { db, blob, config, settings, clock, guard }) => {
  server.get('/stats', { preHandler: guard('owner') }, async () =>
    loadAdminStats(await db.get(), blob, config, (await settings.read()).effective, clock())
  );
};
