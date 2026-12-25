import { EventBoard, EventSharingAction, EventSharingList, EventSharingPreference, EventProfileAction, EventProfileBoard, EventProfileList, EventProfilePreference } from '@vietlearning/contracts/api/private-event-sharing';
import { eventSharing } from '../services/social/privateEventSharing.js';
import type { FastifyPluginAsync } from 'fastify';
import { EventActionSchema, EventId, LearnerEventSchema, LearnerEventsSchema } from '@vietlearning/contracts/api/private-event';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { eventsEnabled, listEvents, playEvent } from '../services/social/privateEvents.js';

export const learnerEventRoutes: FastifyPluginAsync<RouteDeps> = async (server, { settings, config, db, clock }) => {
  if (!eventsEnabled(config)) return;
  server.addHook('onRequest', async (_req, reply) => {
    if (!(await settings.enabled('privateEvents'))) return reply.callNotFound();
  });
  server.get('/private-events', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    return respond(LearnerEventsSchema, await listEvents(await db.get(), user, clock()));
  });
  server.post('/private-events/:id', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const user = requireUserId(req);
    const p = parseOr400(EventId, req.params, reply);
    if (!p) return reply;
    const action = parseOr400(EventActionSchema, req.body, reply);
    if (!action) return reply;
    return respond(LearnerEventSchema, await playEvent(await db.get(), p.id, user, action, clock));
  });

  if (!config.PRIVATE_EVENT_SHARING_ENABLED) return;
  const sharing = eventSharing(clock);
  await server.register(async (sharingScope) => {
    sharingScope.addHook('onRequest', async (_req, reply) => {
      if (!(await settings.enabled('privateEventSharing'))) return reply.callNotFound();
    });
    sharingScope.get('/private-events/sharing', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = requireUserId(req);
      return respond(EventSharingList, await sharing.settings(await db.get(), user));
    });
    sharingScope.get('/private-events/:id/board-v2', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = requireUserId(req);
      const p = parseOr400(EventId, req.params, reply);
      if (!p) return reply;
      return respond(EventBoard, await sharing.board(await db.get(), p.id, user));
    });
    sharingScope.post('/private-events/:id/sharing', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = requireUserId(req);
      const p = parseOr400(EventId, req.params, reply);
      const action = p && parseOr400(EventSharingAction, req.body, reply);
      if (!p || !action) return reply;
      return respond(EventSharingPreference, await sharing.set(await db.get(), p.id, user, action));
    });
    sharingScope.get('/private-events/sharing-v3', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = requireUserId(req);
      return respond(EventProfileList, await sharing.profileSettings(await db.get(), user));
    });
    sharingScope.get('/private-events/:id/board-v3', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = requireUserId(req);
      const p = parseOr400(EventId, req.params, reply);
      if (!p) return reply;
      return respond(EventProfileBoard, await sharing.profileBoard(await db.get(), p.id, user));
    });
    sharingScope.post('/private-events/:id/sharing-v3', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = requireUserId(req);
      const p = parseOr400(EventId, req.params, reply);
      const action = p && parseOr400(EventProfileAction, req.body, reply);
      if (!p || !action) return reply;
      return respond(EventProfilePreference, await sharing.setProfile(await db.get(), p.id, user, action));
    });
  });
};
