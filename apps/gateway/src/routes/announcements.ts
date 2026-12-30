import type { FastifyPluginAsync } from 'fastify';
import { and, desc, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import {
  ANNOUNCEMENTS_LIMIT,
  ANNOUNCEMENTS_PATH,
  AnnouncementConsentParamsSchema,
  AnnouncementListResponseSchema,
  AnnouncementOptInSchema,
  AnnouncementPrefResponseSchema,
  AnnouncementTargetPathSchema
} from '@vietlearning/contracts/api/broadcasts';
import type { RouteDeps } from '../app.js';
import { schema } from '../db/client.js';
import { parseOr400, respond } from '../lib/validate.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { getAnnouncementPref, revokeAnnouncementConsent, setAnnouncementOptIn } from '../services/push/tokens.js';

const PrefQuerySchema = AnnouncementConsentParamsSchema.partial();

export interface AnnouncementRouteDeps extends RouteDeps {
  pushAvailable: boolean;
}

/**
 * Đường dẫn phía người học để tự bật/tắt thông báo đẩy hàng loạt từ chủ app.
 * - Mặc định TẮT, tách hẳn khỏi thông báo chat/gọi và nhắc học.
 * - Loại khách (403 guest_not_allowed).
 * - Chỉ APK mới gửi `announcementCapable: true` và đủ `MIN_ANNOUNCEMENT_BUILD` mới bật được.
 */
export const announcementRoutes: FastifyPluginAsync<AnnouncementRouteDeps> = async (
  server,
  { settings, db, config, clock, pushAvailable }
) => {
  const perRoute = { config: { rateLimit: { max: async () => (await settings.read()).effective.CHAT_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } } };

  const isAvailable = async (): Promise<boolean> =>
    pushAvailable && (await settings.enabled('push')) && (await settings.enabled('broadcastPush'));

  server.get(ANNOUNCEMENTS_PATH.replace(/^\/v1/, ''), perRoute, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    requireUserId(req);
    const b = schema.pushBroadcasts;
    const rows = await (await db.get()).select({
      id: b.id, titleVi: b.titleVi, bodyVi: b.bodyVi, titleEn: b.titleEn, bodyEn: b.bodyEn,
      targetPath: b.targetPath, sentAt: b.sentAt
    }).from(b)
      .where(and(eq(b.status, 'sent'), eq(b.localeFilter, 'all'), isNotNull(b.sentAt), gt(b.sentCount, 0), isNull(b.hiddenAt)))
      .orderBy(desc(b.sentAt), desc(b.id))
      .limit(ANNOUNCEMENTS_LIMIT);
    return respond(AnnouncementListResponseSchema, {
      items: rows.flatMap(({ sentAt, targetPath, ...row }) => {
        const target = AnnouncementTargetPathSchema.safeParse(targetPath);
        return sentAt && target.success ? [{ ...row, sentAt: sentAt.toISOString(), targetPath: target.data }] : [];
      })
    });
  });

  server.get('/push/preferences', perRoute, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const userId = requireUserId(req);
    const q = parseOr400(PrefQuerySchema, req.query ?? {}, reply);
    if (!q) return reply;
    const pref = await getAnnouncementPref(await db.get(), userId, q.consentId);
    if (pref.isGuest) throw new GatewayError(403, 'guest_not_allowed', 'Tài khoản khách không nhận thông báo hàng loạt');
    return respond(AnnouncementPrefResponseSchema, {
      announcementsOptIn: pref.announcementsOptIn,
      available: await isAvailable(),
      ...(pref.deviceOptIn !== undefined ? { deviceOptIn: pref.deviceOptIn } : {})
    });
  });

  server.put('/push/announcements', perRoute, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const userId = requireUserId(req);
    const body = parseOr400(AnnouncementOptInSchema, req.body, reply);
    if (!body) return reply;
    if (body.optIn) {
      if (!(await isAvailable())) {
        throw new GatewayError(503, 'provider_unavailable', 'Thông báo hàng loạt chưa khả dụng');
      }
      if (body.appBuild < config.MIN_ANNOUNCEMENT_BUILD) {
        throw new GatewayError(400, 'unsupported_app_build', 'Cần cập nhật ứng dụng để bật thông báo này');
      }
    }
    const result = await setAnnouncementOptIn(await db.get(), userId, body, clock(), req.principal?.family);
    if (result === 'guest') throw new GatewayError(403, 'guest_not_allowed', 'Tài khoản khách không nhận thông báo hàng loạt');
    if (result === 'session_revoked') throw new GatewayError(401, 'invalid_token', 'Phiên đã bị thu hồi');
    if (result === 'unavailable') throw new GatewayError(403, 'account_unavailable', 'Tài khoản không khả dụng');
    return reply.status(204).send();
  });

  // Cho phép dọn theo consentId cả khi đang đăng xuất / ngoại tuyến vừa nối lại.
  server.delete('/push/announcements/:consentId', perRoute, async (req, reply) => {
    const userId = requireUserId(req);
    const p = parseOr400(AnnouncementConsentParamsSchema, req.params, reply);
    if (!p) return reply;
    await revokeAnnouncementConsent(await db.get(), userId, p.consentId, clock());
    return reply.status(204).send();
  });
};
