import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { AdminErrorCode } from '@vietlearning/contracts/api';
import {
  BroadcastConfirmSchema,
  BroadcastDraftCreateSchema,
  BroadcastDraftUpdateSchema,
  BroadcastIdParamsSchema,
  BroadcastItemSchema,
  BroadcastListResponseSchema,
  BroadcastPreviewResponseSchema,
  BroadcastStatsSchema
} from '@vietlearning/contracts/api/broadcasts';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { AuditLog } from '../../services/audit/audit.js';
import { insertAdminAudit, withAdminAudit, type Tx } from '../../services/admin/audit.js';
import type { AdminCrypto } from '../../services/admin/crypto.js';
import { adminRateKeys } from '../../services/admin/rateKeys.js';
import { getRoles } from '../../services/admin/roles.js';
import { accountUsable, isSessionActive } from '../../services/admin/sessions.js';
import { verifyTotpCode } from '../../services/admin/totp.js';
import { RateCounters } from '../../services/auth/rateCounter.js';
import {
  cancelBroadcast,
  confirmBroadcastTx,
  createBroadcastDraft,
  getBroadcastStats,
  listBroadcasts,
  previewBroadcast,
  updateBroadcastDraft,
  type BroadcastPolicyDeps
} from '../../services/push/broadcasts.js';
import { ADMIN_FAIL_MAX } from './auth.js';
import type { Guard } from './feedback.js';

type Deps = Pick<RouteDeps, 'config' | 'db' | 'clock' | 'audit' | 'settings'> & {
  guard: Guard;
  adminCrypto: AdminCrypto;
  pushProviderReady: boolean;
  kickBroadcasts?: () => void;
};

/**
 * Route quản trị thông báo đẩy hàng loạt (`/admin/v1/broadcasts/*`).
 * CHỈ `owner` được truy cập; xác nhận gửi/hẹn giờ BẮT BUỘC kiểm lại TOTP + số thiết bị ước tính.
 */
export const adminBroadcastRoutes: FastifyPluginAsync<Deps> = async (server, deps) => {
  const { config, db, clock, audit, settings, guard, adminCrypto, pushProviderReady, kickBroadcasts } = deps;
  const owner = { preHandler: guard('owner') };
  const counters = new RateCounters(config.AUTH_OTP_PEPPER ?? '');

  const policy: BroadcastPolicyDeps = {
    minAppBuild: config.MIN_ANNOUNCEMENT_BUILD,
    providerReady: pushProviderReady,
    pushEnabled: () => settings.enabled('push'),
    broadcastEnabled: () => settings.enabled('broadcastPush'),
    maxPerDay: async () => (await settings.read()).effective.BROADCAST_MAX_PER_DAY
  };

  function actorOf(req: FastifyRequest, targetId: string | null = null) {
    const ctx = AuditLog.context(req);
    return {
      actorKind: 'user' as const,
      actorUserId: req.admin!.userId,
      targetType: 'push_broadcast',
      targetId,
      ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null,
      userAgent: ctx.userAgent ?? null
    };
  }

  async function confirmOwnerTotp(tx: Tx, req: FastifyRequest, code: string, now: Date) {
    const { userId, sessionId } = req.admin!;
    if (!(await getRoles(tx, userId)).includes('owner')) return AdminErrorCode.forbidden;
    if (!(await accountUsable(tx, userId)) || !(await isSessionActive(tx, sessionId, userId, now))) {
      return AdminErrorCode.sessionExpired;
    }
    const key = adminRateKeys.totpUser(userId);
    if ((await counters.hit(tx, key, 15 * 60_000, now)) > ADMIN_FAIL_MAX) return AdminErrorCode.rateLimited;
    if (!(await verifyTotpCode(tx, adminCrypto, userId, code, now))) {
      await insertAdminAudit(tx, {
        actorKind: 'user',
        actorUserId: userId,
        action: 'auth.failed',
        targetType: 'admin_account',
        targetId: userId,
        meta: { stage: 'broadcast_totp' },
        ipHash: actorOf(req).ipHash,
        userAgent: actorOf(req).userAgent
      });
      return AdminErrorCode.totpInvalid;
    }
    await counters.unhit(tx, key);
    return null;
  }

  const proofStatus = {
    [AdminErrorCode.forbidden]: 403,
    [AdminErrorCode.sessionExpired]: 401,
    [AdminErrorCode.rateLimited]: 429,
    [AdminErrorCode.totpInvalid]: 403
  };

  server.get('/broadcasts', owner, async () => {
    return respond(BroadcastListResponseSchema, await listBroadcasts(await db.get(), policy, clock()));
  });

  server.get('/broadcasts/stats', owner, async () => {
    return respond(BroadcastStatsSchema, await getBroadcastStats(await db.get(), policy, clock()));
  });

  server.post('/broadcasts', owner, async (req, reply) => {
    const body = parseOr400(BroadcastDraftCreateSchema, req.body, reply);
    if (!body) return reply;
    const now = clock();
    const item = await (await db.get()).transaction(async (tx) => {
      const created = await createBroadcastDraft(tx, req.admin!.userId, body, now);
      await insertAdminAudit(tx, {
        ...actorOf(req, created.id),
        action: 'broadcast.create',
        meta: { targetPath: created.targetPath, localeFilter: created.localeFilter }
      });
      return created;
    });
    return reply.status(201).send(respond(BroadcastItemSchema, item));
  });

  server.patch('/broadcasts/:id', owner, async (req, reply) => {
    const params = parseOr400(BroadcastIdParamsSchema, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(BroadcastDraftUpdateSchema, req.body, reply);
    if (!body) return reply;
    const item = await withAdminAudit(
      await db.get(),
      { ...actorOf(req, params.id), action: 'broadcast.update' },
      (tx) => updateBroadcastDraft(tx, params.id, body, clock())
    );
    return respond(BroadcastItemSchema, item);
  });

  server.post('/broadcasts/:id/preview', owner, async (req, reply) => {
    const params = parseOr400(BroadcastIdParamsSchema, req.params, reply);
    if (!params) return reply;
    const preview = await withAdminAudit(
      await db.get(),
      { ...actorOf(req, params.id), action: 'broadcast.preview' },
      (tx) => previewBroadcast(tx, params.id, config.MIN_ANNOUNCEMENT_BUILD, clock())
    );
    return respond(BroadcastPreviewResponseSchema, preview);
  });

  server.post('/broadcasts/:id/confirm', owner, async (req, reply) => {
    const params = parseOr400(BroadcastIdParamsSchema, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(BroadcastConfirmSchema, req.body, reply);
    if (!body) return reply;

    // Đọc cấu hình runtime TRƯỚC khi mở transaction (PGlite chỉ 1 kết nối: gọi settings.read() trong tx sẽ deadlock).
    const [pushOn, broadcastOn, maxPerDay] = await Promise.all([
      policy.pushEnabled(),
      policy.broadcastEnabled(),
      policy.maxPerDay()
    ]);
    const txPolicy: BroadcastPolicyDeps = {
      ...policy,
      pushEnabled: async () => pushOn,
      broadcastEnabled: async () => broadcastOn,
      maxPerDay: async () => maxPerDay
    };

    const result = await (await db.get()).transaction(async (tx) => {
      const now = clock();
      const error = await confirmOwnerTotp(tx, req, body.code, now);
      if (error) return { error, status: proofStatus[error] };
      const item = await confirmBroadcastTx(tx, params.id, req.admin!.userId, body, txPolicy, now);
      await insertAdminAudit(tx, {
        ...actorOf(req, params.id),
        action: body.mode === 'now' ? 'broadcast.send_now' : 'broadcast.schedule',
        meta: {
          mode: body.mode,
          scheduledAt: item.scheduledAt,
          targetCount: item.targetCount,
          targetPath: item.targetPath,
          localeFilter: item.localeFilter
        }
      });
      return { item };
    });

    if ('error' in result) return reply.status(result.status!).send({ error: result.error });
    if (body.mode === 'now') kickBroadcasts?.();
    return respond(BroadcastItemSchema, result.item);
  });

  server.post('/broadcasts/:id/cancel', owner, async (req, reply) => {
    const params = parseOr400(BroadcastIdParamsSchema, req.params, reply);
    if (!params) return reply;
    const item = await withAdminAudit(
      await db.get(),
      { ...actorOf(req, params.id), action: 'broadcast.cancel' },
      (tx) => cancelBroadcast(tx, params.id, clock())
    );
    return respond(BroadcastItemSchema, item);
  });
};
