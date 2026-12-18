import type { FastifyPluginAsync } from 'fastify';
import { AgeDeclareRequestSchema, AgeDeclareResponseSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
/** Endpoint tương thích app cũ: kiểm đầu vào và trả phản hồi cố định. */
export const meAgeRoutes: FastifyPluginAsync<RouteDeps> = async (server) => {
  server.put('/me/age', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    requireUserId(req);
    if (!parseOr400(AgeDeclareRequestSchema, req.body, reply)) return reply;
    return respond(AgeDeclareResponseSchema, { isAdult: true, lockedUntil: null });
  });
};
