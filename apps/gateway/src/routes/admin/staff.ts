import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  AdminStaffCreateResultSchema, AdminStaffCreateSchema, AdminStaffDeleteResultSchema, AdminStaffDeleteSchema, AdminStaffIdSchema,
  AdminStaffListSchema, AdminStaffUpdateResultSchema, AdminStaffUpdateSchema
} from '@vietlearning/contracts/api/admin-staff';
import { AdminErrorCode } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import type { Guard } from './feedback.js';
import { AuditLog } from '../../services/audit/audit.js';
import {
  adminAccountById, adminPasswordProblem, changeStaffAccount, createStaffAccount, deleteStaffAccount, listStaffAccounts,
  lockStaffWrites, StaffChangeError
} from '../../services/admin/accounts.js';
import { insertAdminAudit } from '../../services/admin/audit.js';
import type { AdminAlerts } from '../../services/admin/alerts.js';
import type { AdminCrypto } from '../../services/admin/crypto.js';
import { getRoles } from '../../services/admin/roles.js';
import { hashPassword } from '../../services/auth/password.js';
import { RateCounters } from '../../services/auth/rateCounter.js';
import { createOwnerProof, PROOF_STATUS } from './ownerProof.js';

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

  const { confirmOwner, finishProofError } = createOwnerProof({
    adminCrypto,
    counters,
    audit,
    adminAlerts,
    actorOf,
    stage: 'staff_totp',
    rateLimitPath: '/admin/v1/staff'
  });
  const proofStatus = PROOF_STATUS;

  server.get('/staff', owner, async (req) => {
    return respond(AdminStaffListSchema, { items: await listStaffAccounts(await db.get(), req.admin!.userId) });
  });

  server.post('/staff', owner, async (req, reply) => {
    const input = parseOr400(AdminStaffCreateSchema, req.body, reply);
    if (!input) return reply;
    // Băm Argon2 ngoài khóa ghi nhân viên để không giữ pg_advisory_xact_lock khi tính toán nặng.
    let temporaryPassword: string;
    do {
      temporaryPassword = randomBytes(24).toString('base64url');
    } while (adminPasswordProblem(temporaryPassword, input.username));
    const passwordHash = await hashPassword(temporaryPassword);
    const result = await (await db.get()).transaction(async (tx) => {
      await lockStaffWrites(tx);
      const now = clock();
      const proof = await confirmOwner(tx, req, input.code, now);
      if (proof) return { error: proof.error, status: proofStatus[proof.error], proof };
      const created = await createStaffAccount(tx, { actor: actorOf(req), now }, adminCrypto, { ...input, passwordHash });
      return created ? { created: { ...created, temporaryPassword } } : { error: 'staff_username_exists', status: 409 };
    });
    if ('error' in result) {
      if ('proof' in result && result.proof) finishProofError(req, result.proof);
      return reply.status(result.status!).send({ error: result.error });
    }
    adminAlerts.notify('role_granted', result.created.id);
    return reply.status(201).send(respond(AdminStaffCreateResultSchema, result.created));
  });

  server.post<{ Params: { id: string } }>('/staff/:id', owner, async (req, reply) => {
    const id = parseOr400(AdminStaffIdSchema, req.params.id, reply);
    const input = id && parseOr400(AdminStaffUpdateSchema, req.body, reply);
    if (!id || !input) return reply;
    // Băm Argon2 ngoài khóa ghi nhân viên; vẫn kiểm lại tài khoản/vai trò/mật khẩu bên trong khóa.
    let preparedHash: string | undefined;
    if (input.action === 'set-password') {
      const d = await db.get();
      const account = await adminAccountById(d, id);
      if (account && !adminPasswordProblem(input.password, account.username)) {
        const isOtherOwner = id !== req.admin!.userId && (await getRoles(d, id)).includes('owner');
        if (!isOtherOwner) preparedHash = await hashPassword(input.password);
      }
    }
    try {
      const result = await (await db.get()).transaction(async (tx) => {
        await lockStaffWrites(tx);
        const now = clock();
        const proof = await confirmOwner(tx, req, input.code, now);
        if (proof) return { error: proof.error, status: proofStatus[proof.error], proof };
        const context = { actor: actorOf(req), now, crypto: adminCrypto, counters };
        if (input.action === 'set-password') {
          const account = await adminAccountById(tx, id);
          if (!account) throw new StaffChangeError('staff_not_found');
          if (id !== req.admin!.userId && (await getRoles(tx, id)).includes('owner')) {
            throw new StaffChangeError('staff_owner_cli_only');
          }
          if (adminPasswordProblem(input.password, account.username)) return { error: 'staff_weak_password', status: 400 };
          const passwordHash = preparedHash ?? await hashPassword(input.password);
          return { updated: await changeStaffAccount(tx, context, id, { action: input.action, passwordHash }) };
        }
        return { updated: await changeStaffAccount(tx, context, id, input) };
      });
      if ('error' in result) {
        if ('proof' in result && result.proof) finishProofError(req, result.proof);
        return reply.status(result.status!).send({ error: result.error });
      }
      const { targetIsOwner, ...payload } = result.updated;
      if (input.action === 'grant' && payload.changed) adminAlerts.notify('role_granted', id);
      if (targetIsOwner) {
        if (input.action === 'revoke' && payload.changed) adminAlerts.notify('role_revoked', id);
        if (input.action === 'disable' && payload.changed) adminAlerts.notify('account_disabled', id);
        if (input.action === 'reset-totp') adminAlerts.notify('totp_reset', id);
        if (input.action === 'set-password') adminAlerts.notify('password_changed', id);
      }
      return respond(AdminStaffUpdateResultSchema, payload);
    } catch (error) {
      if (!(error instanceof StaffChangeError)) throw error;
      const status = error.code === 'staff_not_found' ? 404 : error.code === 'staff_owner_cli_only' ? 403 : 409;
      return reply.status(status).send({ error: error.code });
    }
  });

  server.delete<{ Params: { id: string } }>('/staff/:id', owner, async (req, reply) => {
    const id = parseOr400(AdminStaffIdSchema, req.params.id, reply);
    const input = id && parseOr400(AdminStaffDeleteSchema, req.body, reply);
    if (!id || !input) return reply;
    try {
      const result = await (await db.get()).transaction(async (tx) => {
        await lockStaffWrites(tx);
        const now = clock();
        const proof = await confirmOwner(tx, req, input.code, now);
        if (proof) return { error: proof.error, status: proofStatus[proof.error], proof };
        return { deleted: await deleteStaffAccount(tx, { actor: actorOf(req), now }, id) };
      });
      if ('error' in result) {
        if ('proof' in result && result.proof) finishProofError(req, result.proof);
        return reply.status(result.status!).send({ error: result.error });
      }
      return respond(AdminStaffDeleteResultSchema, result.deleted);
    } catch (error) {
      if (!(error instanceof StaffChangeError)) throw error;
      const status = error.code === 'staff_not_found' ? 404 : error.code === 'staff_owner_cli_only' ? 403 : 409;
      return reply.status(status).send({ error: error.code });
    }
  });
};
