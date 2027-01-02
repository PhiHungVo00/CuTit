import type { FastifyRequest } from 'fastify';
import { AdminErrorCode } from '@vietlearning/contracts/api';
import { AuditLog } from '../../services/audit/audit.js';
import type { AdminAlerts } from '../../services/admin/alerts.js';
import { insertAdminAudit, type Tx } from '../../services/admin/audit.js';
import type { AdminCrypto } from '../../services/admin/crypto.js';
import { adminRateKeys } from '../../services/admin/rateKeys.js';
import { getRoles } from '../../services/admin/roles.js';
import { accountUsable, isSessionActive } from '../../services/admin/sessions.js';
import { verifyTotpCode } from '../../services/admin/totp.js';
import type { RateCounters } from '../../services/auth/rateCounter.js';
import { ADMIN_FAIL_MAX } from './auth.js';

export const PROOF_STATUS = {
  [AdminErrorCode.forbidden]: 403,
  [AdminErrorCode.sessionExpired]: 401,
  [AdminErrorCode.rateLimited]: 429,
  // 401 ở client dành cho phiên hết hạn và sẽ tự refresh.
  [AdminErrorCode.totpInvalid]: 403
} as const;

export type ProofError = {
  error: keyof typeof PROOF_STATUS;
  alertTotpFailures?: boolean;
};

export async function ownerSessionError(tx: Tx, req: FastifyRequest, now: Date): Promise<ProofError['error'] | null> {
  const { userId, sessionId } = req.admin!;
  if (!(await getRoles(tx, userId)).includes('owner')) return AdminErrorCode.forbidden;
  if (!(await accountUsable(tx, userId)) || !(await isSessionActive(tx, sessionId, userId, now))) {
    return AdminErrorCode.sessionExpired;
  }
  return null;
}

export function createOwnerProof(deps: {
  adminCrypto: AdminCrypto;
  counters: RateCounters;
  audit: AuditLog;
  adminAlerts: AdminAlerts;
  actorOf: (req: FastifyRequest) => { actorKind: 'user'; actorUserId: string; ipHash: string | null; userAgent?: string | null };
  stage: string;
  rateLimitPath: string;
}) {
  const { adminCrypto, counters, audit, adminAlerts, actorOf, stage, rateLimitPath } = deps;

  async function confirmOwner(tx: Tx, req: FastifyRequest, code: string, now: Date): Promise<ProofError | null> {
    // Kiểm lại bên trong khóa/giao dịch vì một thao tác khác có thể vừa thu quyền hoặc phiên.
    const error = await ownerSessionError(tx, req, now);
    if (error) return { error };
    const { userId } = req.admin!;
    const keys = [adminRateKeys.totpIp(req.ip), adminRateKeys.totpUser(userId)];
    let blocked = false;
    let justBlocked = false;
    for (const key of keys) {
      const count = await counters.hit(tx, key, 15 * 60_000, now);
      if (count > ADMIN_FAIL_MAX) blocked = true;
      if (count === ADMIN_FAIL_MAX + 1) justBlocked = true;
    }
    if (blocked) {
      if (justBlocked) {
        await insertAdminAudit(tx, {
          ...actorOf(req),
          action: 'auth.failed',
          targetType: 'admin_account',
          targetId: userId,
          meta: { stage, reason: 'rate_limited' }
        });
      }
      return { error: AdminErrorCode.rateLimited, alertTotpFailures: justBlocked };
    }
    if (!(await verifyTotpCode(tx, adminCrypto, userId, code, now))) {
      await insertAdminAudit(tx, {
        ...actorOf(req),
        action: 'auth.failed',
        targetType: 'admin_account',
        targetId: userId,
        meta: { stage }
      });
      return { error: AdminErrorCode.totpInvalid };
    }
    for (const key of keys) await counters.unhit(tx, key);
    return null;
  }

  function finishProofError(req: FastifyRequest, result: ProofError): void {
    if (result.error === AdminErrorCode.rateLimited) {
      audit.noteRateLimited(AuditLog.context(req), rateLimitPath);
      if (result.alertTotpFailures) adminAlerts.notify('totp_failures', req.admin!.userId);
    }
  }

  return { confirmOwner, finishProofError };
}
