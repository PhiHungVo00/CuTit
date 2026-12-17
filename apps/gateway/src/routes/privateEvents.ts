import { EventBoard, EventSharingAction, EventSharingList, EventSharingPreference } from '@vietlearning/contracts/api/private-event-sharing';
import { eventSharing } from '../services/social/privateEventSharing.js';
import type { FastifyPluginAsync } from 'fastify';
import { EventActionSchema, EventId, LearnerEventSchema, LearnerEventsSchema } from '@vietlearning/contracts/api/private-event';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { listEvents, pilotGroup, playEvent } from '../services/social/privateEvents.js';

export const learnerEventRoutes: FastifyPluginAsync<RouteDeps> = async (server, { config, db, clock }) => {
  const group = pilotGroup(config);
  if (!group) return;
  server.get('/private-events', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    return respond(LearnerEventsSchema, await listEvents(await db.get(), group, user, clock()));
  });
  server.post('/private-events/:id', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    const p = parseOr400(EventId, req.params, reply);
    if (!p) return reply;
    const action = parseOr400(EventActionSchema, req.body, reply);
    if (!action) return reply;
    return respond(LearnerEventSchema, await playEvent(await db.get(), group, p.id, user, action, clock));
  });

  if (!config.PRIVATE_EVENT_SHARING_ENABLED) return;
  const sharing = eventSharing(group, clock);
  server.get('/private-events/sharing', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    return respond(EventSharingList, await sharing.settings(await db.get(), user));
  });
  server.get('/private-events/:id/board-v2', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    const p = parseOr400(EventId, req.params, reply);
    if (!p) return reply;
    return respond(EventBoard, await sharing.board(await db.get(), p.id, user));
  });
  server.post('/private-events/:id/sharing', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    const p = parseOr400(EventId, req.params, reply);
    const action = p && parseOr400(EventSharingAction, req.body, reply);
    if (!p || !action) return reply;
    return respond(EventSharingPreference, await sharing.set(await db.get(), p.id, user, action));
  });
};
