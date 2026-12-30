import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { PushConsentParamsSchema, PushTokenParamsSchema, PushTokenSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { parseOr400 } from '../lib/validate.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { assertEligible, closedChatEligibility, type ChatEligibilityFn } from '../services/chat/eligibility.js';
import { registerPushToken, removePushToken, revokePushConsent } from '../services/push/tokens.js';

export interface PushTokenDeps extends RouteDeps {
  eligibility?: ChatEligibilityFn;
}

/**
 * Dự án 4, Task 10 — token thiết bị cho thông báo đẩy. userId luôn lấy từ token đăng nhập.
 * - POST: chỉ người ĐỦ điều kiện chat (khách/dưới 18 không có lý do nhận push chat).
 * - DELETE: mọi người đã đăng nhập (đăng xuất/mất quyền vẫn phải hủy được); chỉ xóa token CỦA MÌNH, luôn 204
 *   (token lạ hoặc của người khác cũng 204: không lộ token nào thuộc ai).
 */
export const pushTokenRoutes: FastifyPluginAsync<PushTokenDeps> = async (server, { settings, db, config, eligibility: gate, clock }) => {
  const eligibility = gate ?? closedChatEligibility;
  const perRoute = { config: { rateLimit: { max: async () => (await settings.read()).effective.CHAT_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } } };
  const enabled = async (): Promise<void> => {
    if (!(await settings.enabled('chat'))) throw new GatewayError(404, 'chat_disabled', 'Tính năng nhắn tin chưa được bật');
    if (!(await settings.enabled('push'))) throw new GatewayError(503, 'provider_unavailable', 'Thông báo đẩy chưa khả dụng');
  };

  // Không xin quyền Android hoặc liên hệ Firebase khi máy chủ chưa thể phục vụ.
  server.post('/chat/push-capability', perRoute, async (req, reply) => {
    await enabled();
    await assertEligible(await db.get(), eligibility, requireUserId(req));
    return reply.header('Cache-Control', 'no-store').status(204).send();
  });

  // Có thể dọn sau khi ngoại tuyến/kết thúc tiến trình, không cần lưu token FCM trên WebView.
  server.delete('/chat/push-consents/:consentId', perRoute, async (req, reply) => {
    const userId = requireUserId(req);
    const p = parseOr400(PushConsentParamsSchema, req.params, reply);
    if (!p) return reply;
    await revokePushConsent(await db.get(), userId, p.consentId);
    return reply.status(204).send();
  });

  server.post('/chat/push-tokens', perRoute, async (req: FastifyRequest, reply) => {
    await enabled();
    const userId = requireUserId(req);
    const d = await db.get();
    await assertEligible(d, eligibility, userId);
    const body = parseOr400(PushTokenSchema, req.body, reply);
    if (!body) return reply;
    // 401: client làm mới phiên; máy đã bị thu hồi thì làm mới thất bại => đăng xuất, hủy push ở máy
    if (!(await registerPushToken(d, userId, body, clock(), req.principal?.family))) {
      throw new GatewayError(401, 'invalid_token', 'Phiên đã bị thu hồi');
    }
    return reply.status(204).send();
  });

  server.delete('/chat/push-tokens/:token', perRoute, async (req: FastifyRequest, reply) => {
    const userId = requireUserId(req);
    const p = parseOr400(PushTokenParamsSchema, req.params, reply);
    if (!p) return reply;
    await removePushToken(await db.get(), userId, p.token);
    return reply.status(204).send();
  });
};
