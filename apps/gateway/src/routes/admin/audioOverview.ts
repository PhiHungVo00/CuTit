import type { FastifyPluginAsync } from 'fastify';
import { AdminAudioCoverageSchema, AdminAudioQueueQuerySchema, AdminAudioQueueSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { hasRole } from '../../services/admin/roles.js';
import { audioCoverage, audioReviewQueue } from '../../services/content/audioOverview.js';
import type { Guard } from './feedback.js';

export const adminAudioOverviewRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, guard }) => {
  const read = guard(['editor', 'reviewer']);
  server.get('/audio-coverage', { preHandler: read }, async () =>
    respond(AdminAudioCoverageSchema, await audioCoverage(await db.get())));

  server.get('/audio-review', { preHandler: read }, async (req, reply) => {
    const query = parseOr400(AdminAudioQueueQuerySchema, req.query, reply);
    if (!query) return reply;
    const { userId, roles } = req.admin!;
    return respond(AdminAudioQueueSchema, await audioReviewQueue(await db.get(), userId, hasRole(roles, 'reviewer'), query.offset, hasRole(roles, 'owner')));
  });
};
