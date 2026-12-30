import type { FastifyPluginAsync } from 'fastify';
import { BlockedUserListSchema } from '@vietlearning/contracts/api/blocks';
import type { RouteDeps } from '../app.js';
import { respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { listBlocked } from '../services/social/blocks.js';
import { requireChatEligible } from '../services/social/eligibility.js';

/**
 * GET /v1/chat/blocks (#608). Cùng điều kiện với PUT/DELETE ở `friends.ts`: người bị khóa chat hay chưa có handle vẫn
 * tự quản được, và KHÔNG bị cờ tạm tắt chat chặn (bỏ chặn luôn mở).
 */
export const blockListRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, clock }) => {
  server.get('/chat/blocks', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const userId = requireUserId(req);
    const d = await db.get();
    await requireChatEligible(d, userId, clock(), ['restricted', 'no_handle']);
    return respond(BlockedUserListSchema, { blocked: await listBlocked(d, userId) });
  });
};
