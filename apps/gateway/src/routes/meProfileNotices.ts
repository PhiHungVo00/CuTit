import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ProfileNoticesResponseSchema, PROFILE_NOTICES_PATH } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { dismissProfileNotice, waitingProfileNotices } from '../services/account/profileNotices.js';

const Params = z.object({ id: z.string().uuid() });
const PATH = PROFILE_NOTICES_PATH.replace(/^\/v1/, '');

/** Lời nhắc về ảnh, tên của CHÍNH mình. Số chưa đóng đi kèm `GET /v1/feedback/mine/unread-count` để không thêm yêu cầu lúc mở app. */
export const meProfileNoticeRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, clock }) => {
  server.get(PATH, async (req, reply) => {
    reply.header('cache-control', 'private, no-store');
    const userId = requireUserId(req);
    return respond(ProfileNoticesResponseSchema, { items: await waitingProfileNotices(await db.get(), userId) });
  });
  server.post(`${PATH}/:id/dismiss`, async (req, reply) => {
    const userId = requireUserId(req);
    const p = parseOr400(Params, req.params, reply);
    if (!p) return reply;
    if (!(await dismissProfileNotice(await db.get(), userId, p.id, clock()))) return reply.status(404).send({ error: 'not_found' });
    return reply.status(204).send();
  });
};
