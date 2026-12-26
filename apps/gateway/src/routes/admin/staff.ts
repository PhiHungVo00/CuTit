import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  AdminStaffCreateResultSchema, AdminStaffCreateSchema, AdminStaffIdSchema,
  AdminStaffListSchema, AdminStaffUpdateResultSchema, AdminStaffUpdateSchema
} from '@vietlearning/contracts/api/admin-staff';
import { AdminErrorCode } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import type { Guard } from './feedback.js';
import { ADMIN_FAIL_MAX } from './auth.js';
import { AuditLog } from '../../services/audit/audit.js';
import {
  adminAccountById, adminPasswordProblem, changeStaffAccount, createStaffAccount, listStaffAccounts,
  lockStaffWrites, StaffChangeError
} from '../../services/admin/accounts.js';
import { insertAdminAudit, type Tx } from '../../services/admin/audit.js';
import type { AdminAlerts } from '../../services/admin/alerts.js';
import type { AdminCrypto } from '../../services/admin/crypto.js';
import { getRoles } from '../../services/admin/roles.js';
import { accountUsable, isSessionActive } from '../../services/admin/sessions.js';
import { verifyTotpCode } from '../../services/admin/totp.js';
import { hashPassword } from '../../services/auth/password.js';
import { RateCounters } from '../../services/auth/rateCounter.js';
import { adminRateKeys } from '../../services/admin/rateKeys.js';

type StaffDeps = Pick<RouteDeps, 'config' | 'db' | 'clock' | 'audit'> & {
  guard: Guard;
  adminCrypto: AdminCrypto;
  adminAlerts: AdminAlerts;
};

export const adminStaffRoutes: FastifyPluginAsync<StaffDeps> = async (server, deps) => {
  const { config, db, clock, audit, guard, adminCrypto, adminAlerts } = deps;
  const owner = { preHandler: guard('owner') };
  const counters = new RateCounters(config.AUTH_OTP_PEPPER ?? '');

  server.addHook('onSend', async (_req, reply, payload) => {
    reply.header('cache-control', 'no-store');
    return payload;
  });

  function actorOf(req: FastifyRequest) {
    const { ip, userAgent } = AuditLog.context(req);
    return { actorKind: 'user' as const, actorUserId: req.admin!.userId, ipHash: ip ? audit.hashIp(ip) : null, userAgent };
  }

  async function confirmOwner(tx: Tx, req: FastifyRequest, code: string, now: Date) {
    const { userId, sessionId } = req.admin!;
    // Kiểm lại bên trong khóa vì một thao tác khác có thể vừa thu quyền/phiên.
    if (!(await getRoles(tx, userId)).includes('owner')) return AdminErrorCode.forbidden;
    if (!(await accountUsable(tx, userId)) || !(await isSessionActive(tx, sessionId, userId, now))) {
      return AdminErrorCode.sessionExpired;
    }
    const key = adminRateKeys.totpUser(userId);
    if (await counters.hit(tx, key, 15 * 60_000, now) > ADMIN_FAIL_MAX) return AdminErrorCode.rateLimited;
    if (!(await verifyTotpCode(tx, adminCrypto, userId, code, now))) {
      await insertAdminAudit(tx, {
        ...actorOf(req), action: 'auth.failed', targetType: 'admin_account', targetId: userId, meta: { stage: 'staff_totp' }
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
    // 401 ở client dành cho phiên hết hạn và sẽ tự refresh.
    [AdminErrorCode.totpInvalid]: 403
  };

  server.get('/staff', owner, async (req) => {
    return respond(AdminStaffListSchema, { items: await listStaffAccounts(await db.get(), req.admin!.userId) });
  });

  server.post('/staff', owner, async (req, reply) => {
    const input = parseOr400(AdminStaffCreateSchema, req.body, reply);
    if (!input) return reply;
    const result = await (await db.get()).transaction(async (tx) => {
      await lockStaffWrites(tx);
      const now = clock();
      const error = await confirmOwner(tx, req, input.code, now);
      if (error) return { error, status: proofStatus[error] };
      let temporaryPassword: string;
      do {
        temporaryPassword = randomBytes(24).toString('base64url');
      } while (adminPasswordProblem(temporaryPassword, input.username));
      const passwordHash = await hashPassword(temporaryPassword);
      const created = await createStaffAccount(tx, { actor: actorOf(req), now }, adminCrypto, { ...input, passwordHash });
      return created ? { created: { ...created, temporaryPassword } } : { error: 'staff_username_exists', status: 409 };
    });
    if ('error' in result) return reply.status(result.status!).send({ error: result.error });
    adminAlerts.notify('role_granted', result.created.id);
    return reply.status(201).send(respond(AdminStaffCreateResultSchema, result.created));
  });

  server.post<{ Params: { id: string } }>('/staff/:id', owner, async (req, reply) => {
    const id = parseOr400(AdminStaffIdSchema, req.params.id, reply);
    const input = id && parseOr400(AdminStaffUpdateSchema, req.body, reply);
    if (!id || !input) return reply;
    try {
      const result = await (await db.get()).transaction(async (tx) => {
        await lockStaffWrites(tx);
        const now = clock();
        const error = await confirmOwner(tx, req, input.code, now);
        if (error) return { error, status: proofStatus[error] };
        const context = { actor: actorOf(req), now, crypto: adminCrypto, counters };
        if (input.action === 'set-password') {
          const account = await adminAccountById(tx, id);
          if (!account) throw new StaffChangeError('staff_not_found');
          if (adminPasswordProblem(input.password, account.username)) return { error: 'staff_weak_password', status: 400 };
          const passwordHash = await hashPassword(input.password);
          return { updated: await changeStaffAccount(tx, context, id, { action: input.action, passwordHash }) };
        }
        return { updated: await changeStaffAccount(tx, context, id, input) };
      });
      if ('error' in result) return reply.status(result.status!).send({ error: result.error });
      if (input.action === 'grant' && result.updated.changed) adminAlerts.notify('role_granted', id);
      return respond(AdminStaffUpdateResultSchema, result.updated);
    } catch (error) {
      if (!(error instanceof StaffChangeError)) throw error;
      return reply.status(error.code === 'staff_not_found' ? 404 : 409).send({ error: error.code });
    }
  });
};
