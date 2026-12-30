import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { FriendErrorCode, FriendRequestCreateResponseSchema } from '@vietlearning/contracts/api';
import {
  FriendSearchInviteParamsSchema,
  FriendSearchRequestSchema,
  FriendSearchResponseSchema,
  FriendSearchSettingSchema,
  SEARCH_DISABLED
} from '@vietlearning/contracts/api/friend-search';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { AuditLog } from '../services/audit/audit.js';
import { requireUserId, GatewayError } from '../pipeline/RequestPipeline.js';
import { RateCounters } from '../services/auth/rateCounter.js';
import { requireChatEligible } from '../services/social/eligibility.js';
import { findableByName, inviteFound, searchPeople, setFindableByName } from '../services/social/search.js';

/** /v1/friends/search — một ô tìm bạn (tên không dấu hoặc @tên). Chủ app tắt được (`friendSearch`). */
export const friendSearchRoutes: FastifyPluginAsync<RouteDeps> = async (server, { settings, db, config, audit, clock }) => {
  const counters = new RateCounters(config.AUTH_OTP_PEPPER ?? '');
  // Trần theo ngày (giữ trong DB): 40 lần/phút cả ngày vẫn đủ để gom danh sách người bật tìm theo tên
  const SEARCHES_PER_DAY = 1000;
  const key = config.AUTH_OTP_PEPPER ?? '';
  // Gõ tới đâu tìm tới đó (client chờ 300 ms) nên rộng hơn lời mời, nhưng vẫn đủ chặt để không quét được danh bạ
  const searchLimit = { rateLimit: { max: 40, timeWindow: '1 minute' } };

  const guard = async (req: FastifyRequest) => {
    const userId = requireUserId(req);
    if (await settings.paused('chat')) throw new GatewayError(404, 'chat_disabled', 'Tính năng nhắn tin đang tạm tắt');
    return { userId, d: await db.get() };
  };
  const requireSearch = async () => {
    if (!(await settings.enabled('friendSearch'))) throw new GatewayError(404, SEARCH_DISABLED, 'Tìm theo tên đang tạm tắt');
  };

  server.post('/friends/search', { config: searchLimit }, async (req, reply) => {
    await requireSearch();
    const { userId, d } = await guard(req);
    const body = parseOr400(FriendSearchRequestSchema, req.body, reply);
    if (!body) return reply;
    await requireChatEligible(d, userId, clock());
    if ((await counters.hit(d, `friend-search-day:${userId}`, 86_400_000, clock())) > SEARCHES_PER_DAY)
      throw new GatewayError(429, FriendErrorCode.requestLimit, 'Hôm nay bạn đã tìm quá nhiều lần');
    reply.header('cache-control', 'private, no-store');
    return respond(FriendSearchResponseSchema, { results: await searchPeople(d, userId, body.q, key, clock()) });
  });

  server.post('/friends/search/:id/invite', { config: searchLimit }, async (req, reply) => {
    await requireSearch();
    const { userId, d } = await guard(req);
    const params = parseOr400(FriendSearchInviteParamsSchema, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(FriendSearchRequestSchema, req.body, reply);
    if (!body) return reply;
    await requireChatEligible(d, userId, clock()); // mã kết quả không hết hạn: người vừa bị khóa không được dùng lại
    const ctx = AuditLog.context(req);
    try {
      const out = await inviteFound(d, userId, body.q, params.id, key, { now: clock(), counters });
      audit.record('friends.request_sent', { outcome: 'success', userId, ctx });
      return respond(FriendRequestCreateResponseSchema, out);
    } catch (err) {
      audit.record('friends.request_sent', { outcome: 'failure', userId, ctx });
      throw err;
    }
  });

  // Quyền riêng tư của chính mình: đọc/đổi được cả khi chủ app đang tắt tìm kiếm
  server.get('/friends/search-setting', async (req, reply) => {
    const userId = requireUserId(req);
    reply.header('cache-control', 'private, no-store');
    return respond(FriendSearchSettingSchema, { findableByName: await findableByName(await db.get(), userId) });
  });

  server.put('/friends/search-setting', async (req, reply) => {
    const userId = requireUserId(req);
    const body = parseOr400(FriendSearchSettingSchema, req.body, reply);
    if (!body) return reply;
    const d = await db.get();
    if (!(await setFindableByName(d, userId, body.findableByName, clock())))
      throw new GatewayError(409, FriendErrorCode.nameRequired, 'Hãy đặt tên hiển thị trước');
    // trả giá trị đã lưu, không chép lại thân yêu cầu (CodeQL: reflected XSS)
    return respond(FriendSearchSettingSchema, { findableByName: await findableByName(d, userId) });
  });
};
