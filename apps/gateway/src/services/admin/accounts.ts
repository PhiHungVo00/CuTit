import { and, eq, sql } from 'drizzle-orm';
import { PASSWORD_MAX } from '@vietlearning/contracts/api';
import { ADMIN_STAFF_PASSWORD_MIN } from '@vietlearning/contracts/api/admin-staff';
import type { StaffRole } from '@vietlearning/contracts/db';
import { schema, type Db } from '../../db/client.js';
import { isWeakAdminPassword } from '../auth/password.js';
import { RateCounters } from '../auth/rateCounter.js';
import { insertAdminAudit, type AdminAuditEntry, type Tx } from './audit.js';
import type { AdminCrypto } from './crypto.js';
import { issueInvite } from './invite.js';
import { adminRateKeys } from './rateKeys.js';
import { grantRole, hasOtherEnabledOwner, revokeRole } from './roles.js';
import { revokeAllSessions } from './sessions.js';

/**
 * Tài khoản quản trị — bảng `admin_accounts`, TÁCH HẲN khỏi tài khoản học (spec 2026-12-21).
 * Không đọc users/identities/password_credentials: tên học không đăng nhập được trang quản trị và ngược lại.
 * CLI và màn Nhân viên ghi qua cùng nghiệp vụ quản trị.
 */
export interface AdminAccount {
  id: string;
  username: string;
  passwordHash: string;
  email: string | null;
  disabledAt: Date | null;
  /** Mốc đổi mật khẩu: đưa vào vé đăng nhập => đổi mật khẩu làm vé cũ vô hiệu */
  passwordChangedAt: Date;
}

type Exec = Db | Tx;

const cols = {
  id: schema.adminAccounts.id,
  username: schema.adminAccounts.username,
  passwordHash: schema.adminAccounts.passwordHash,
  email: schema.adminAccounts.email,
  disabledAt: schema.adminAccounts.disabledAt,
  passwordChangedAt: schema.adminAccounts.passwordChangedAt
};

/** Theo tên đã chuẩn hóa (chữ thường); null = không có */
export async function findAdminAccount(db: Exec, username: string): Promise<AdminAccount | null> {
  const [row] = await db.select(cols).from(schema.adminAccounts).where(eq(schema.adminAccounts.username, username));
  return row ?? null;
}

export async function adminAccountById(db: Exec, id: string): Promise<AdminAccount | null> {
  const [row] = await db.select(cols).from(schema.adminAccounts).where(eq(schema.adminAccounts.id, id));
  return row ?? null;
}

/** Tạo tài khoản; null = tên đã có */
export async function createAdminAccount(
  tx: Exec,
  input: { username: string; passwordHash: string; email?: string | null },
  now: Date
): Promise<string | null> {
  const rows = await tx
    .insert(schema.adminAccounts)
    .values({ username: input.username, passwordHash: input.passwordHash, email: input.email ?? null, createdAt: now, passwordChangedAt: now })
    .onConflictDoNothing()
    .returning({ id: schema.adminAccounts.id });
  return rows[0]?.id ?? null;
}

export async function setAdminPassword(tx: Exec, id: string, passwordHash: string, now: Date): Promise<void> {
  await tx.update(schema.adminAccounts).set({ passwordHash, passwordChangedAt: now }).where(eq(schema.adminAccounts.id, id));
}

export async function setAdminDisabled(tx: Exec, id: string, disabledAt: Date | null): Promise<void> {
  await tx.update(schema.adminAccounts).set({ disabledAt }).where(eq(schema.adminAccounts.id, id));
}

export async function listStaffAccounts(db: Db, actorId: string) {
  const a = schema.adminAccounts;
  const r = schema.staffRoles;
  const t = schema.staffTotp;
  const rows = await db
    .select({
      id: a.id, username: a.username, email: a.email, disabledAt: a.disabledAt,
      totpConfirmed: sql<boolean>`${t.confirmedAt} is not null`,
      roles: sql<StaffRole[]>`coalesce(json_agg(${r.role} order by ${r.role}) filter (where ${r.role} is not null), '[]'::json)`
    })
    .from(a)
    .leftJoin(r, eq(a.id, r.adminId))
    .leftJoin(t, eq(a.id, t.adminId))
    .groupBy(a.id, t.confirmedAt)
    .orderBy(a.username);
  return rows.map(({ disabledAt, ...row }) => ({ ...row, disabled: Boolean(disabledAt), isSelf: row.id === actorId }));
}

export function adminPasswordProblem(password: string, username: string): string | null {
  if (password.length < ADMIN_STAFF_PASSWORD_MIN) return `Mật khẩu quản trị cần ít nhất ${ADMIN_STAFF_PASSWORD_MIN} ký tự.`;
  if (password.length > PASSWORD_MAX) return `Mật khẩu quá dài (tối đa ${PASSWORD_MAX} ký tự).`;
  if (isWeakAdminPassword(password, username)) return 'Mật khẩu quá dễ đoán (phổ biến hoặc chứa tên đăng nhập). Chọn mật khẩu khác.';
  return null;
}

export type StaffChange =
  | { action: 'grant' | 'revoke'; role: StaffRole }
  | { action: 'enable' | 'disable' | 'unlock' | 'reset-totp' }
  | { action: 'set-password'; passwordHash: string };

type Actor = Pick<AdminAuditEntry, 'actorKind' | 'actorUserId' | 'ipHash' | 'userAgent'>;
type StaffWrite = { actor: Actor; now: Date };

export type StaffConflict = 'staff_self_lock' | 'staff_self_delete' | 'staff_last_owner' | 'staff_not_found' | 'staff_owner_cli_only';
export class StaffChangeError extends Error {
  constructor(readonly code: StaffConflict) {
    super(code);
  }
}

/** Mọi lệnh CLI/web lấy cùng khóa trước khi kiểm vai trò và ghi, kể cả khi chạy ở các tiến trình khác nhau. */
export async function lockStaffWrites(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(434, 1)`);
}

function accountAudit(context: StaffWrite, targetId: string, action: AdminAuditEntry['action'], meta?: AdminAuditEntry['meta']) {
  return { ...context.actor, action, targetType: 'admin_account', targetId, meta };
}

/** Gọi trong transaction đã lấy lockStaffWrites. */
export async function createStaffAccount(
  tx: Tx,
  context: StaffWrite,
  crypto: AdminCrypto,
  input: { username: string; email?: string | null; role: StaffRole; passwordHash: string }
): Promise<{ id: string; inviteCode: string } | null> {
  const id = await createAdminAccount(tx, input, context.now);
  if (!id) return null;
  await grantRole(tx, id, input.role, context.actor.actorUserId);
  const inviteCode = await issueInvite(tx, crypto, id, context.now);
  await insertAdminAudit(tx, accountAudit(context, id, 'account.create', { role: input.role }));
  return { id, inviteCode };
}

/** Gọi trong transaction đã lấy lockStaffWrites. */
export async function changeStaffAccount(
  tx: Tx,
  context: StaffWrite & { crypto?: AdminCrypto | null; counters?: RateCounters },
  id: string,
  change: StaffChange
): Promise<{ changed: boolean; inviteCode?: string; targetIsOwner: boolean }> {
  const a = schema.adminAccounts;
  const r = schema.staffRoles;
  const [account] = await tx.select({ username: a.username, disabledAt: a.disabledAt }).from(a).where(eq(a.id, id));
  if (!account) throw new StaffChangeError('staff_not_found');
  const [ownerRole] = await tx.select({ id: r.adminId }).from(r).where(and(eq(r.adminId, id), eq(r.role, 'owner')));
  const targetIsOwner = Boolean(ownerRole);
  const { action } = change;
  const { actor, now } = context;
  const removingOwner = action === 'revoke' && change.role === 'owner';
  if (actor.actorUserId === id && (action === 'disable' || removingOwner || action === 'reset-totp')) {
    throw new StaffChangeError('staff_self_lock');
  }
  if (
    actor.actorKind === 'user' &&
    actor.actorUserId !== id &&
    targetIsOwner &&
    (action === 'reset-totp' || action === 'set-password' || removingOwner || action === 'disable')
  ) {
    throw new StaffChangeError('staff_owner_cli_only');
  }

  switch (action) {
    case 'grant': {
      if (!context.crypto) throw new Error('Thiếu cấu hình mã mời quản trị');
      const changed = await grantRole(tx, id, change.role, actor.actorUserId);
      const t = schema.staffTotp;
      const [totp] = await tx.select({ confirmedAt: t.confirmedAt }).from(t).where(eq(t.adminId, id));
      const inviteCode = totp?.confirmedAt ? undefined : await issueInvite(tx, context.crypto, id, now);
      if (changed) await revokeAllSessions(tx, id, now);
      if (changed || inviteCode) {
        await insertAdminAudit(tx, accountAudit(context, id, 'role.grant', { role: change.role, changed, inviteIssued: Boolean(inviteCode) }));
      }
      return { changed, inviteCode, targetIsOwner };
    }
    case 'revoke': {
      const changed = await revokeRole(tx, id, change.role);
      if (!changed) return { changed, targetIsOwner };
      if (removingOwner && !account.disabledAt && !(await hasOtherEnabledOwner(tx, id))) {
        throw new StaffChangeError('staff_last_owner');
      }
      await revokeAllSessions(tx, id, now);
      await insertAdminAudit(tx, accountAudit(context, id, 'role.revoke', { role: change.role }));
      break;
    }
    case 'enable':
    case 'disable': {
      const disable = action === 'disable';
      if (Boolean(account.disabledAt) === disable) return { changed: false, targetIsOwner };
      if (disable && targetIsOwner && !(await hasOtherEnabledOwner(tx, id))) {
        throw new StaffChangeError('staff_last_owner');
      }
      await setAdminDisabled(tx, id, disable ? now : null);
      if (disable) await revokeAllSessions(tx, id, now);
      await insertAdminAudit(tx, accountAudit(context, id, disable ? 'account.disable' : 'account.enable'));
      break;
    }
    case 'unlock': {
      if (!context.counters) throw new Error('Thiếu cấu hình bộ đếm đăng nhập quản trị');
      await context.counters.clear(tx, adminRateKeys.name(account.username));
      await context.counters.clear(tx, adminRateKeys.totpUser(id));
      await insertAdminAudit(tx, accountAudit(context, id, 'account.enable', { operation: 'unlock_login' }));
      break;
    }
    case 'set-password':
      await setAdminPassword(tx, id, change.passwordHash, now);
      await revokeAllSessions(tx, id, now);
      await insertAdminAudit(tx, accountAudit(context, id, 'account.password'));
      break;
    case 'reset-totp': {
      if (!context.crypto) throw new Error('Thiếu cấu hình mã mời quản trị');
      await tx.delete(schema.staffTotp).where(eq(schema.staffTotp.adminId, id));
      await revokeAllSessions(tx, id, now);
      const inviteCode = await issueInvite(tx, context.crypto, id, now);
      await insertAdminAudit(tx, accountAudit(context, id, 'totp.reset'));
      return { changed: true, inviteCode, targetIsOwner };
    }
  }
  return { changed: true, targetIsOwner };
}

/** Xóa tài khoản nhân viên (không cho tự xóa chính mình hoặc xóa owner khác qua web). Gọi trong transaction đã lấy lockStaffWrites. */
export async function deleteStaffAccount(
  tx: Tx,
  context: StaffWrite,
  id: string
): Promise<{ id: string; deleted: true }> {
  const a = schema.adminAccounts;
  const r = schema.staffRoles;
  const t = schema.staffTotp;
  const [account] = await tx.select({ username: a.username }).from(a).where(eq(a.id, id));
  if (!account) throw new StaffChangeError('staff_not_found');
  if (context.actor.actorUserId === id) throw new StaffChangeError('staff_self_delete');
  const [ownerRole] = await tx.select({ id: r.adminId }).from(r).where(and(eq(r.adminId, id), eq(r.role, 'owner')));
  if (ownerRole) throw new StaffChangeError('staff_owner_cli_only');
  const [totp] = await tx.select({ confirmedAt: t.confirmedAt }).from(t).where(eq(t.adminId, id));
  // Nhật ký quản trị không có khóa ngoại tới admin_accounts: ghi trước khi xóa để giữ nguyên truy vết.
  await insertAdminAudit(tx, accountAudit(context, id, 'account.delete', {
    username: account.username,
    hadTotp: Boolean(totp?.confirmedAt)
  }));
  await tx.delete(a).where(eq(a.id, id));
  return { id, deleted: true };
}
