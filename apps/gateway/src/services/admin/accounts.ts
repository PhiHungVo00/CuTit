import { eq } from 'drizzle-orm';
import { schema, type Db } from '../../db/client.js';
import type { Tx } from './audit.js';

/**
 * Tài khoản quản trị — bảng `admin_accounts`, TÁCH HẲN khỏi tài khoản học (spec 2026-12-21).
 * Không đọc users/identities/password_credentials: tên học không đăng nhập được trang quản trị và ngược lại.
 * Chỉ CLI (`admin:create`, `admin:set-password`, `admin:disable`) ghi bảng này.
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
