import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  BroadcastConfirmSchema,
  BroadcastDeleteResultSchema,
  BroadcastDraftCreateSchema,
  BroadcastDraftUpdateSchema,
  BroadcastIdParamsSchema,
  BroadcastItemSchema,
  BroadcastListResponseSchema,
  BroadcastPreviewResponseSchema,
  BroadcastStatsSchema,
  BroadcastVisibilitySchema
} from '@vietlearning/contracts/api/broadcasts';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { AuditLog } from '../../services/audit/audit.js';
import type { AdminAlerts } from '../../services/admin/alerts.js';
import { insertAdminAudit, withAdminAudit } from '../../services/admin/audit.js';
import type { AdminCrypto } from '../../services/admin/crypto.js';
import { RateCounters } from '../../services/auth/rateCounter.js';
import {
  cancelBroadcast,
  confirmBroadcastTx,
  createBroadcastDraft,
  deleteBroadcastDraft,
  getBroadcastStats,
  listBroadcasts,
  previewBroadcast,
  setBroadcastHidden,
  updateBroadcastDraft,
  type BroadcastPolicyDeps
} from '../../services/push/broadcasts.js';
import type { Guard } from './feedback.js';
import { createOwnerProof, PROOF_STATUS } from './ownerProof.js';

type Deps = Pick<RouteDeps, 'config' | 'db' | 'clock' | 'audit' | 'settings'> & {
  guard: Guard;
  adminCrypto: AdminCrypto;
  adminAlerts: AdminAlerts;
  pushProviderReady: boolean;
  kickBroadcasts?: () => void;
};

/**
 * Route quản trị thông báo đẩy hàng loạt (`/admin/v1/broadcasts/*`).
 * CHỈ `owner` được truy cập; xác nhận gửi/hẹn giờ BẮT BUỘC kiểm lại TOTP + số thiết bị ước tính.
 */
export const adminBroadcastRoutes: FastifyPluginAsync<Deps> = async (server, deps) => {
  const { config, db, clock, audit, settings, guard, adminCrypto, adminAlerts, pushProviderReady, kickBroadcasts } = deps;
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

  const { confirmOwner, finishProofError } = createOwnerProof({
    adminCrypto,
    counters,
    audit,
    adminAlerts,
    actorOf: (req) => {
      const ctx = AuditLog.context(req);
      return {
        actorKind: 'user' as const,
        actorUserId: req.admin!.userId,
        ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null,
        userAgent: ctx.userAgent ?? null
      };
    },
    stage: 'broadcast_totp',
    rateLimitPath: '/admin/v1/broadcasts'
  });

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
      const proof = await confirmOwner(tx, req, body.code, now);
      if (proof) return { error: proof.error, status: PROOF_STATUS[proof.error], proof };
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

    if ('error' in result) {
      if ('proof' in result && result.proof) finishProofError(req, result.proof);
      return reply.status(result.status!).send({ error: result.error });
    }
    kickBroadcasts?.(); // cả hẹn giờ: job đang ngủ phải nạp mốc mới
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

  server.delete('/broadcasts/:id', owner, async (req, reply) => {
    const params = parseOr400(BroadcastIdParamsSchema, req.params, reply);
    if (!params) return reply;
    const entry = {
      ...actorOf(req, params.id),
      action: 'broadcast.delete' as const,
      meta: {} as Record<string, unknown>
    };
    const deleted = await withAdminAudit(await db.get(), entry, async (tx) => {
      const res = await deleteBroadcastDraft(tx, params.id);
      Object.assign(entry.meta, res.meta);
      return res.result;
    });
    return respond(BroadcastDeleteResultSchema, deleted);
  });

  server.post('/broadcasts/:id/visibility', owner, async (req, reply) => {
    const params = parseOr400(BroadcastIdParamsSchema, req.params, reply);
    if (!params) return reply;
    const body = parseOr400(BroadcastVisibilitySchema, req.body, reply);
    if (!body) return reply;
    const item = await withAdminAudit(
      await db.get(),
      { ...actorOf(req, params.id), action: body.hidden ? 'broadcast.hide' : 'broadcast.unhide', meta: { hidden: body.hidden } },
      (tx) => setBroadcastHidden(tx, params.id, body.hidden, clock())
    );
    return respond(BroadcastItemSchema, item);
  });
};
