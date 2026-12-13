import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  StationCreateRequestSchema, StationCreatedSchema, StationEntrySchema, StationIdParamsSchema, StationListSchema,
} from '@vietlearning/contracts/api/content-station';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { AuditLog } from '../../services/audit/audit.js';
import { createStation, listStations, revokeStation } from '../../services/content/stations.js';
import { WorkflowError } from '../../services/content/workflow.js';
import type { Guard } from './feedback.js';

/**
 * Quản lý trạm dựng âm thanh (`/admin/v1/content/stations`), chỉ owner (cấp/thu hồi mã trạm).
 * Mã gốc chỉ xuất hiện một lần trong phản hồi POST tạo trạm; mọi phản hồi khác không chứa mã.
 */
export const adminContentStationRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { guard, db, clock, audit }) => {
  const owner = guard('owner');
  function staff(req: FastifyRequest) {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  }
  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof WorkflowError) return reply.status(err.statusCode).send({ error: err.code, ...err.extra });
    throw err;
  };

  server.post('/stations', { preHandler: owner }, async (req, reply) => {
    const body = parseOr400(StationCreateRequestSchema, req.body, reply);
    if (!body) return reply;
    try {
      const created = await createStation(await db.get(), body.name, staff(req), clock());
      return reply.status(201).send(respond(StationCreatedSchema, created));
    } catch (err) {
      return fail(reply, err);
    }
  });

  server.get('/stations', { preHandler: owner }, async () =>
    respond(StationListSchema, { items: await listStations(await db.get()) }));

  server.post('/stations/:id/revoke', { preHandler: owner }, async (req, reply) => {
    const params = parseOr400(StationIdParamsSchema, req.params, reply);
    if (!params) return reply;
    try {
      const revoked = await revokeStation(await db.get(), params.id, staff(req), clock());
      return respond(StationEntrySchema, revoked);
    } catch (err) {
      return fail(reply, err);
    }
  });
};
