import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  AdminEventCancelResultSchema, AdminEventDeleteResultSchema, AdminEventSchema, AdminEventsSchema, AdminManagedEventsSchema, EventCancelSchema, EventDraftSchema,
  EventDraftUpdateSchema, EventId, EventRejectSchema, EventReviewSchema
} from '@vietlearning/contracts/api/private-event';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { AuditLog } from '../../services/audit/audit.js';
import { withAdminAudit } from '../../services/admin/audit.js';
import { hasRole } from '../../services/admin/roles.js';
import {
  advanceEvent, cancelEvent, deleteEventDraft, draftEvent, EVENT_REJECTION_AUDIT, eventsEnabled, managedStaffEvents,
  rejectEvent, staffEvents, updateEventDraft
} from '../../services/social/privateEvents.js';
import type { Guard } from './feedback.js';

type Deps = Pick<RouteDeps, 'config' | 'audit' | 'db' | 'clock'> & { guard: Guard };

export const adminEventRoutes: FastifyPluginAsync<Deps> = async (server, { config, audit, guard, db, clock }) => {
  if (!eventsEnabled(config)) return;
  const edit = guard(['editor', 'reviewer']);
  const review = guard('reviewer');
  const actor = (req: FastifyRequest) => {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, targetType: 'private_event',
      ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  };
  server.get('/private-events', { preHandler: edit }, async (req) =>
    respond(AdminEventsSchema, await staffEvents(await db.get(), req.admin!.userId, clock())));
  server.get('/private-events/management', { preHandler: edit }, async (req) =>
    respond(AdminManagedEventsSchema, await managedStaffEvents(await db.get(), req.admin!.userId, clock())));
  server.post('/private-events', { preHandler: edit }, async (req, reply) => {
    const body = parseOr400(EventDraftSchema, req.body, reply);
    if (!body) return reply;
    const id = randomUUID();
    const row = await withAdminAudit(await db.get(), { ...actor(req), action: 'event.create', targetId: id },
      (tx) => draftEvent(tx, id, req.admin!.userId, body, clock));
    return respond(AdminEventSchema, row);
  });
  server.put('/private-events/:id', { preHandler: edit }, async (req, reply) => {
    const params = parseOr400(EventId, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(EventDraftUpdateSchema, req.body, reply);
    if (!body) return reply;
    const row = await withAdminAudit(await db.get(), { ...actor(req), action: 'event.update', targetId: params.id },
      (tx) => updateEventDraft(tx, params.id, req.admin!.userId, body, clock));
    return respond(AdminEventSchema, row);
  });
  server.delete('/private-events/:id', { preHandler: edit }, async (req, reply) => {
    const params = parseOr400(EventId, req.params, reply);
    if (!params) return reply;
    const isOwner = hasRole(req.admin!.roles, 'owner');
    const row = await withAdminAudit(await db.get(), { ...actor(req), action: 'event.delete', targetId: params.id },
      (tx) => deleteEventDraft(tx, params.id, req.admin!.userId, isOwner, clock));
    return respond(AdminEventDeleteResultSchema, row);
  });
  server.post('/private-events/:id/reject', { preHandler: review }, async (req, reply) => {
    const params = parseOr400(EventId, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(EventRejectSchema, req.body, reply);
    if (!body) return reply;
    const row = await withAdminAudit(await db.get(), {
      ...actor(req), action: EVENT_REJECTION_AUDIT, targetId: params.id, meta: { reason: body.reason }
    }, (tx) => rejectEvent(tx, params.id, req.admin!.userId, clock));
    return respond(AdminEventSchema, row);
  });
  server.post('/private-events/:id/cancel', { preHandler: review }, async (req, reply) => {
    const params = parseOr400(EventId, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(EventCancelSchema, req.body, reply);
    if (!body) return reply;
    const row = await withAdminAudit(await db.get(), {
      ...actor(req), action: 'event.cancel', targetId: params.id, meta: { reason: body.reason }
    }, (tx) => cancelEvent(tx, params.id, req.admin!.userId, body.reason, clock));
    return respond(AdminEventCancelResultSchema, row);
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
      (tx) => advanceEvent(tx, p.id, req.admin!.userId, body.action, clock));
    return respond(AdminEventSchema, row);
  });
};
