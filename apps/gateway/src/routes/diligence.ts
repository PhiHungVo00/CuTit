import type { FastifyPluginAsync } from 'fastify';
import {
  DiligenceState, DiligenceChoice, DiligencePair, DiligenceTotals, DiligenceBegin,
  DiligenceRun, DiligenceFinish, DiligenceResult
} from '@vietlearning/contracts/api/diligence';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { beginRun, chooseSharing, comparePair, finishRun, shareState } from '../services/social/diligence.js';

export const diligenceRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, config, clock }) => {
  const enabled = config.CHAT_ENABLED && config.DILIGENCE_ENABLED;
  const limits = { rateLimit: { max: config.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } };
  server.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  // Khi đóng cổng, chỉ chủ tài khoản còn được xem và rút lựa chọn đã bật.
  server.get('/diligence', async req =>
    respond(DiligenceState, await shareState(await db.get(), requireUserId(req), clock(), enabled)));
  server.post('/diligence/choice', { config: limits }, async (req, reply) => {
    const body = parseOr400(DiligenceChoice, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceState, await chooseSharing(await db.get(), requireUserId(req), body, clock, enabled));
  });
  if (!enabled) return;
  server.post('/diligence/compare', async (req, reply) => {
    const body = parseOr400(DiligencePair, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceTotals, await comparePair(await db.get(), requireUserId(req), body.friendshipId, clock));
  });
  server.post('/diligence/start', { config: limits }, async (req, reply) => {
    const body = parseOr400(DiligenceBegin, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceRun, await beginRun(await db.get(), requireUserId(req), body, clock));
  });
  server.post('/diligence/finish', { config: limits }, async (req, reply) => {
    const body = parseOr400(DiligenceFinish, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceResult, await finishRun(await db.get(), requireUserId(req), body, clock));
  });
};
