import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { ChatWarningsResponseSchema, ReportCreateResponseSchema, ReportCreateSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { assertEligible, closedChatEligibility, type ChatEligibilityFn } from '../services/chat/eligibility.js';
import { createReport, listWarnings } from '../services/chat/reports.js';

export interface ChatReportDeps extends RouteDeps {
  eligibility?: ChatEligibilityFn;
}

/**
 * Dự án 4, Task 17 — POST /v1/chat/reports, GET /v1/chat/warnings. Cùng hook với các route chat: cờ → xác thực → cổng điều kiện
 * (dưới 18, khách, bị khóa → từ chối TRƯỚC khi đọc body). Người báo cáo luôn là người trong token.
 */
export const chatReportRoutes: FastifyPluginAsync<ChatReportDeps> = async (server, { db, config, settings, blob, eligibility: gate, clock }) => {
  const eligibility = gate ?? closedChatEligibility;
  const perRoute = { config: { rateLimit: { max: async () => (await settings.read()).effective.CHAT_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } } };

  // Chỉ chặn khi tắt bằng biến môi trường; khi chủ app tạm tắt chat, người học vẫn phải báo cáo lạm dụng được.
  server.addHook('preHandler', async (req: FastifyRequest) => {
    if (!config.CHAT_ENABLED) throw new GatewayError(404, 'chat_disabled', 'Tính năng nhắn tin chưa được bật');
    await assertEligible(await db.get(), eligibility, requireUserId(req));
  });

  server.post('/chat/reports', perRoute, async (req, reply) => {
    const userId = requireUserId(req);
    const body = parseOr400(ReportCreateSchema, req.body, reply);
    if (!body) return reply;
    return respond(ReportCreateResponseSchema, await createReport(await db.get(), userId, body, clock(), { blob, limits: (await settings.read()).effective }));
  });

  server.get('/chat/warnings', perRoute, async (req) => {
    return respond(ChatWarningsResponseSchema, await listWarnings(await db.get(), requireUserId(req), clock()));
  });
};
