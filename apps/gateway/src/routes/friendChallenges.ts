import type { FastifyPluginAsync } from 'fastify';
import {
  ChallengeFriendParams, FriendChallengeActionSchema, FriendChallengeSchema, FriendChallengesSchema
} from '@vietlearning/contracts/api/friend-challenge';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { changeChallenge, listChallenges } from '../services/social/friendChallenges.js';

export const friendChallengeRoutes: FastifyPluginAsync<RouteDeps> = async (server, { settings, db, clock }) => {
  server.addHook('onRequest', async (_req, reply) => {
    if (!(await settings.enabled('friendChallenges'))) return reply.callNotFound();
  });
  server.get('/friend-challenges', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    return respond(FriendChallengesSchema, await listChallenges(await db.get(), user, clock()));
  });

  const limits = { rateLimit: { max: async () => (await settings.read()).effective.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } };
  server.post('/friend-challenges/:friendshipId', { config: limits }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    const params = parseOr400(ChallengeFriendParams, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(FriendChallengeActionSchema, req.body, reply);
    if (!body) return reply;
    return respond(FriendChallengeSchema, await changeChallenge(await db.get(), user, params.friendshipId, body, clock));
  });
};
