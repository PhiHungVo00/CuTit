import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  CallIdParamsSchema,
  CallJoinResponseSchema,
  CallStartResponseSchema,
  CallStartSchema,
  CallStatsSchema,
  IceServersResponseSchema
} from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { schema } from '../db/client.js';
import { parseOr400, respond } from '../lib/validate.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import type { CallsService } from '../services/calls/calls.js';

export interface CallRouteDeps extends RouteDeps {
  calls: CallsService;
}

/**
 * Dự án 4, Task 13 — /v1/calls/*. Cờ CHAT_ENABLED → xác thực (userId luôn từ token). Cổng điều kiện (đủ 18, không khách, không khóa)
 * kiểm trong service ở `start`/`join`/`ice` — KHÔNG ở hook chung để người mất điều kiện vẫn rời/từ chối được cuộc gọi đang có.
 */
export const callRoutes: FastifyPluginAsync<CallRouteDeps> = async (server, { settings, config, db, calls }) => {
  const perRoute = { config: { rateLimit: { max: async () => (await settings.read()).effective.CHAT_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } } };
  const requireCallsOn = async () => {
    const { effective } = await settings.read();
    if (!effective.chat) throw new GatewayError(404, 'chat_disabled', 'Tính năng nhắn tin chưa được bật');
    if (!effective.friendCalls) throw new GatewayError(404, 'call_not_found');
  };
  const requireCallKindOn = async (callId: string) => {
    const { effective } = await settings.read();
    if (!effective.chat) throw new GatewayError(404, 'chat_disabled', 'Tính năng nhắn tin chưa được bật');
    if (!effective.friendCalls) throw new GatewayError(404, 'call_not_found');
    if (effective.friendVoiceCalls && effective.friendVideoCalls) return;
    const [row] = await (await db.get()).select({ kind: schema.calls.kind }).from(schema.calls).where(eq(schema.calls.id, callId));
    if (!row) return;
    if (!(row.kind === 'video' ? effective.friendVideoCalls : effective.friendVoiceCalls)) {
      throw new GatewayError(404, 'call_not_found');
    }
  };
  // Tắt bằng env thì chặn mọi route; tạm tắt ở trang quản trị vẫn cho rời/từ chối và ghi nhận lưu lượng TURN của cuộc gọi đang mở.
  server.addHook('preHandler', async (req: FastifyRequest) => {
    if (!config.CHAT_ENABLED) throw new GatewayError(404, 'chat_disabled', 'Tính năng nhắn tin chưa được bật');
    requireUserId(req);
  });

  // phản hồi có thể chứa credential TURN: không bao giờ cho lưu đệm
  server.addHook('onSend', async (_req, reply) => {
    reply.header('cache-control', 'no-store');
  });

  server.post('/calls', { ...perRoute, preHandler: requireCallsOn }, async (req, reply) => {
    const body = parseOr400(CallStartSchema, req.body, reply);
    if (!body) return reply;
    const { effective } = await settings.read();
    if (!(body.kind === 'video' ? effective.friendVideoCalls : effective.friendVoiceCalls)) {
      throw new GatewayError(404, 'call_not_found');
    }
    return respond(CallStartResponseSchema, await calls.start(requireUserId(req), body));
  });

  // credential TURN: chỉ khi đang ở trong cuộc gọi `:id` (không có đường chung cho mọi tài khoản)
  server.get('/calls/:id/ice', { ...perRoute, preHandler: requireCallsOn }, async (req, reply) => {
    const p = parseOr400(CallIdParamsSchema, req.params, reply);
    if (!p) return reply;
    await requireCallKindOn(p.id);
    return respond(IceServersResponseSchema, await calls.iceServers(requireUserId(req), p.id));
  });

  server.post('/calls/:id/join', { ...perRoute, preHandler: requireCallsOn }, async (req, reply) => {
    const p = parseOr400(CallIdParamsSchema, req.params, reply);
    if (!p) return reply;
    await requireCallKindOn(p.id);
    return respond(CallJoinResponseSchema, await calls.join(requireUserId(req), p.id));
  });

  server.post('/calls/:id/decline', perRoute, async (req, reply) => {
    const p = parseOr400(CallIdParamsSchema, req.params, reply);
    if (!p) return reply;
    await calls.decline(requireUserId(req), p.id);
    return reply.code(204).send();
  });

  server.post('/calls/:id/leave', perRoute, async (req, reply) => {
    const p = parseOr400(CallIdParamsSchema, req.params, reply);
    if (!p) return reply;
    await calls.leave(requireUserId(req), p.id);
    return reply.code(204).send();
  });

  server.post('/calls/:id/stats', perRoute, async (req, reply) => {
    const p = parseOr400(CallIdParamsSchema, req.params, reply);
    const body = parseOr400(CallStatsSchema, req.body, reply);
    if (!p || !body) return reply;
    await calls.stats(requireUserId(req), p.id, body.relaySeconds);
    return reply.code(204).send();
  });
};
