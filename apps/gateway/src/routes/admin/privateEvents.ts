import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  AdminEventSchema, AdminEventsSchema, EventDraftSchema, EventId, EventReviewSchema
} from '@vietlearning/contracts/api/private-event';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { AuditLog } from '../../services/audit/audit.js';
import { withAdminAudit } from '../../services/admin/audit.js';
import { advanceEvent, draftEvent, pilotGroup, staffEvents } from '../../services/social/privateEvents.js';
import type { Guard } from './feedback.js';

export const adminEventRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { config, audit, guard, db, clock }) => {
  const group = pilotGroup(config);
  if (!group) return;
  const edit = guard(['editor', 'reviewer']);
  const review = guard('reviewer');
  const actor = (req: FastifyRequest) => {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, targetType: 'private_event',
      ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  };
  server.get('/private-events', { preHandler: edit }, async (req) =>
    respond(AdminEventsSchema, await staffEvents(await db.get(), group, req.admin!.userId, clock())));
  server.post('/private-events', { preHandler: edit }, async (req, reply) => {
    const body = parseOr400(EventDraftSchema, req.body, reply);
    if (!body) return reply;
    const id = randomUUID();
    const row = await withAdminAudit(await db.get(), { ...actor(req), action: 'event.create', targetId: id },
      (tx) => draftEvent(tx, group, id, req.admin!.userId, body, clock));
    return respond(AdminEventSchema, row);
  });
  server.post('/private-events/:id', { preHandler: async (req, reply) => {
    const action = (req.body as { action?: unknown } | undefined)?.action;
    return (action === 'submit' ? edit : review)(req, reply);
  } }, async (req, reply) => {
    const p = parseOr400(EventId, req.params, reply);
    if (!p) return reply;
    const body = parseOr400(EventReviewSchema, req.body, reply);
    if (!body) return reply;
    const row = await withAdminAudit(await db.get(), { ...actor(req), action: `event.${body.action}`, targetId: p.id },
      (tx) => advanceEvent(tx, group, p.id, req.admin!.userId, body.action, clock));
    return respond(AdminEventSchema, row);
  });
};
