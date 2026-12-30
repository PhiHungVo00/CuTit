import type { FastifyPluginAsync } from 'fastify';
import { AdminSettingsSchema, AdminSettingsUpdateSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { AuditLog } from '../../services/audit/audit.js';
import type { Guard } from './feedback.js';

export const adminSettingsRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard; kickBroadcasts?: () => void }> = async (server, { settings, guard, audit, kickBroadcasts }) => {
  const owner = { preHandler: guard('owner') };
  server.get('/settings', owner, async () => respond(AdminSettingsSchema, await settings.read()));
  server.put('/settings', owner, async (req, reply) => {
    const update = parseOr400(AdminSettingsUpdateSchema, req.body, reply);
    if (!update) return reply;
    const key = settings.invalidKey(update);
    if (key) return reply.status(400).send({ error: 'invalid_request', message: 'Giá trị không thể ghi đè cấu hình môi trường', key });

    const context = AuditLog.context(req);
    const result = await settings.update(update, {
      actorKind: 'user', actorUserId: req.admin!.userId,
      action: 'settings.update', targetType: 'runtime_settings',
      meta: update, ipHash: context.ip ? audit.hashIp(context.ip) : null, userAgent: context.userAgent ?? null
    });
    // Chiến dịch đến hạn lúc công tắc tắt đang chờ lâu: bật lại thì gửi ngay, không đợi mốc thử lại.
    if ('push' in update || 'broadcastPush' in update) kickBroadcasts?.();
    return respond(AdminSettingsSchema, result);
  });
};
