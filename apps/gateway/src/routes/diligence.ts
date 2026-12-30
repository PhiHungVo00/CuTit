import type { FastifyPluginAsync } from 'fastify';
import {
  DiligenceReady, DiligenceChoice, DiligencePair, DiligencePairState, DiligenceBegin,
  DiligenceRun, DiligenceFinish, DiligenceResult
} from '@vietlearning/contracts/api/diligence';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { beginRun, chooseSharing, readPair, readyFor, finishRun } from '../services/social/diligence.js';

export const diligenceRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, config, clock, settings }) => {
  const live = config.CHAT_ENABLED && config.DILIGENCE_ENABLED;
  const limits = { rateLimit: { max: async () => (await settings.read()).effective.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } };
  server.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  server.get<{ Querystring: { list?: string } }>('/diligence', async req =>
    respond(DiligenceReady, await readyFor(await db.get(), requireUserId(req), clock(), await settings.enabled('diligence'), req.query.list === '1')));
  server.post('/diligence/pair', async (req, reply) => {
    const body = parseOr400(DiligencePair, req.body, reply);
    if (!body) return reply;
    return respond(DiligencePairState, await readPair(await db.get(), requireUserId(req), body.friendshipId, clock, await settings.enabled('diligence')));
  });
  server.post('/diligence/choice', { config: limits }, async (req, reply) => {
    const body = parseOr400(DiligenceChoice, req.body, reply);
    if (!body) return reply;
    return respond(DiligencePairState, await chooseSharing(await db.get(), requireUserId(req), body, clock, await settings.enabled('diligence')));
  });
  if (!live) return;
  server.post('/diligence/start', { config: limits }, async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    const body = parseOr400(DiligenceBegin, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceRun, await beginRun(await db.get(), requireUserId(req), body, clock));
  });
  server.post('/diligence/finish', { config: limits }, async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    const body = parseOr400(DiligenceFinish, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceResult, await finishRun(await db.get(), requireUserId(req), body, clock));
  });
};
