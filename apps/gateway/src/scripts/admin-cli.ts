import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { EmailSchema, StaffRoleSchema, UsernameSchema } from '@vietlearning/contracts/api';
import { loadConfig } from '../config.js';
import { createDbProvider, type Db } from '../db/client.js';
import { redactDbErrorText } from '../lib/dbErrorRedact.js';
import { createMailProvider, type MailProvider } from '../services/mail/MailProvider.js';
import { sendAdminAlert, type AdminAlertKind } from '../services/admin/alerts.js';
import {
  adminPasswordProblem, changeStaffAccount, createStaffAccount, findAdminAccount, lockStaffWrites,
  StaffChangeError, type StaffChange
} from '../services/admin/accounts.js';
import { AdminCrypto } from '../services/admin/crypto.js';
import { hashPassword } from '../services/auth/password.js';
import { RateCounters } from '../services/auth/rateCounter.js';

export { adminPasswordProblem } from '../services/admin/accounts.js';
export { ADMIN_STAFF_PASSWORD_MIN as ADMIN_PASSWORD_MIN } from '@vietlearning/contracts/api/admin-staff';

/**
 * CLI tài khoản quản trị. Người vận hành có quyền DB dùng CLI để tạo chủ đầu tiên hoặc quản lý nhân viên.
 *   pnpm --filter @vietlearning/gateway admin:create --username <x> --role owner [--email <địa chỉ>]   (hỏi mật khẩu 2 lần, ẩn ký tự)
 *   pnpm --filter @vietlearning/gateway admin:grant --username <x> --role <owner|editor|reviewer|support>
 *   pnpm --filter @vietlearning/gateway admin:revoke --username <x> --role <owner|editor|reviewer|support>
 *   pnpm --filter @vietlearning/gateway admin:reset-totp --username <x>
 *   pnpm --filter @vietlearning/gateway admin:set-password --username <x>   (hỏi mật khẩu mới, đóng mọi phiên)
 *   pnpm --filter @vietlearning/gateway admin:disable --username <x>   /   admin:enable --username <x>
 *   pnpm --filter @vietlearning/gateway admin:unlock --username <x>   (gỡ khóa đăng nhập theo tên + theo tài khoản; chạy cùng AUTH_OTP_PEPPER với Gateway)
 * Tài khoản quản trị nằm ở bảng `admin_accounts` RIÊNG, không phải tài khoản học: tên học không dùng được ở đây và ngược lại.
 * Mật khẩu KHÔNG bao giờ nhận qua tham số dòng lệnh (lộ trong lịch sử shell): hỏi ẩn ký tự, hoặc `--password-stdin` cho script/e2e.
 * `create`/`grant` (khi chưa có mã 6 số xác nhận) và `reset-totp` IN RA MÃ MỜI dùng một lần (hết hạn 24 giờ): bắt buộc ở bước đăng ký
 * mã 6 số đầu tiên => biết mật khẩu mà không có mã mời thì không giành được đăng ký TOTP của chủ. Cần ADMIN_MFA_KEY để băm mã mời.
 * Mỗi lệnh ghi `admin_audit_log` với tác nhân `cli` TRONG CÙNG transaction với thay đổi. Có hiệu lực ngay (hook đọc DB mỗi request).
 * - grant/revoke/reset-totp/set-password/disable: đóng phiên khi thay đổi quyền hoặc thông tin đăng nhập.
 * - PGlite (dev): dừng Gateway trước khi chạy lệnh (một thư mục dữ liệu chỉ một tiến trình mở).
 * - Không in ra khóa/mật khẩu/mã (trừ mã mời, chỉ hiện một lần); tên đăng nhập là thứ người vận hành tự gõ nên được phép hiện lại.
 */
const Args = z.object({ username: UsernameSchema, role: StaffRoleSchema.optional(), email: EmailSchema.optional() });

export interface CliContext {
  db: Db;
  now?: () => Date;
  /** Có thì gửi cảnh báo "được cấp vai trò" (best effort); bỏ trống = không gửi */
  mail?: MailProvider;
  mailDailyCap?: number;
  /** ADMIN_MFA_KEY (băm mã mời). Thiếu => create/grant/reset-totp từ chối (không cấp quyền mà không có cách đăng ký an toàn) */
  mfaKey?: string;
  /** AUTH_OTP_PEPPER của Gateway (HMAC khóa bộ đếm) — cần cho `unlock` */
  pepper?: string;
  /** Đọc mật khẩu (create/set-password): hỏi ẩn ký tự hoặc đọc stdin. Thiếu => hai lệnh này từ chối. */
  readPassword?: () => Promise<string>;
  out?: (line: string) => void;
}

export interface CliResult {
  code: number;
  message: string;
  /** Mã mời in ra (chỉ create/grant/reset-totp khi cần đăng ký mã 6 số) */
  inviteCode?: string;
}

function parseFlags(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) flags[a.slice(2)] = argv[++i];
    else flags[a.slice(2)] = '';
  }
  return flags;
}

const COMMANDS = ['create', 'grant', 'revoke', 'reset-totp', 'set-password', 'disable', 'enable', 'unlock'] as const;
const USAGE =
  'Cách dùng: admin-cli <create|grant|revoke|reset-totp|set-password|disable|enable|unlock> --username <tên> [--role <owner|editor|reviewer|support>] [--email <địa chỉ>] [--password-stdin]';

/** Chạy một lệnh; không gọi process.exit (test gọi trực tiếp). */
export async function runAdminCli(argv: string[], ctx: CliContext): Promise<CliResult> {
  const [command, ...rest] = argv;
  const flags = parseFlags(rest);
  if ('password' in flags) return { code: 2, message: 'Không nhận mật khẩu trên dòng lệnh (lộ trong lịch sử shell). Bỏ --password; lệnh sẽ hỏi ẩn ký tự, hoặc dùng --password-stdin.' };
  const parsed = Args.safeParse({ username: flags.username, role: flags.role, email: flags.email });
  if (!command || !(COMMANDS as readonly string[]).includes(command) || !parsed.success) {
    return { code: 2, message: USAGE };
  }
  const { username, role, email } = parsed.data;
  if ((command === 'create' || command === 'grant' || command === 'revoke') && !role) return { code: 2, message: `Thiếu --role. ${USAGE}` };
  const now = (ctx.now ?? (() => new Date()))();
  const crypto = ctx.mfaKey ? new AdminCrypto(ctx.mfaKey) : null;
  if ((command === 'create' || command === 'grant' || command === 'reset-totp') && !crypto) {
    return { code: 1, message: 'Thiếu ADMIN_MFA_KEY: cần khóa này để băm mã mời đăng ký mã 6 số. Đặt biến môi trường rồi chạy lại.' };
  }

  const actor = { actorKind: 'cli' as const, actorUserId: null };
  const context = { actor, now, crypto, counters: ctx.pepper ? new RateCounters(ctx.pepper) : undefined };
  if (command === 'create' || command === 'set-password') {
    const existing = await findAdminAccount(ctx.db, username);
    if (command === 'create' && existing) return { code: 1, message: 'Đã có tài khoản quản trị với tên này. Dùng admin:grant để thêm vai trò.' };
    if (command === 'set-password' && !existing) {
      return { code: 1, message: 'Không tìm thấy tài khoản quản trị với tên này (tạo bằng admin:create trước; tài khoản học không dùng được).' };
    }
    if (!ctx.readPassword) return { code: 1, message: 'Không đọc được mật khẩu: chạy trong terminal (hỏi ẩn ký tự) hoặc dùng --password-stdin.' };
    const password = await ctx.readPassword();
    const problem = adminPasswordProblem(password, username);
    if (problem) return { code: 1, message: problem };
    const passwordHash = await hashPassword(password);

    if (command === 'create') {
      const created = await ctx.db.transaction(async (tx) => {
        await lockStaffWrites(tx);
        return createStaffAccount(tx, context, crypto!, { username, email, role: role!, passwordHash });
      });
      if (!created) return { code: 1, message: 'Đã có tài khoản quản trị với tên này. Dùng admin:grant để thêm vai trò.' };
      await notifyAdmin(ctx, 'role_granted', created.id, now);
      return { code: 0, inviteCode: created.inviteCode, message: `Đã tạo tài khoản quản trị với vai trò ${role}. ${inviteMessage(created.inviteCode)}` };
    }
    return applyChange(ctx, context, username, { action: 'set-password', passwordHash });
  }

  switch (command) {
    case 'grant':
    case 'revoke':
      return applyChange(ctx, context, username, { action: command, role: role! });
    case 'unlock':
      if (!context.counters) return { code: 1, message: 'Thiếu AUTH_OTP_PEPPER: cần đúng giá trị mà Gateway đang dùng để gỡ bộ đếm.' };
      return applyChange(ctx, context, username, { action: command });
    case 'enable':
    case 'disable':
    case 'reset-totp':
      return applyChange(ctx, context, username, { action: command });
    default:
      return { code: 2, message: USAGE };
  }
}

function inviteMessage(inviteCode: string): string {
  return `MÃ MỜI đăng ký mã 6 số (dùng một lần, hết hạn sau 24 giờ, chỉ hiện lần này): ${inviteCode}
Đăng nhập trang quản trị, nhập mã mời rồi đăng ký mã 6 số.`;
}

async function notifyAdmin(ctx: CliContext, kind: AdminAlertKind, id: string, now: Date): Promise<void> {
  if (ctx.mail) await sendAdminAlert(ctx.db, ctx.mail, { MAIL_DAILY_CAP: ctx.mailDailyCap ?? 450 }, kind, id, now).catch(() => undefined);
}

async function applyChange(
  ctx: CliContext,
  context: Parameters<typeof changeStaffAccount>[1],
  username: string,
  change: StaffChange
): Promise<CliResult> {
  try {
    const outcome = await ctx.db.transaction(async (tx) => {
      await lockStaffWrites(tx);
      const account = await findAdminAccount(tx, username);
      if (!account) return null;
      return { id: account.id, ...(await changeStaffAccount(tx, context, account.id, change)) };
    });
    if (!outcome) return { code: 1, message: 'Không tìm thấy tài khoản quản trị với tên này (tạo bằng admin:create trước; tài khoản học không dùng được).' };
    const { id, changed, inviteCode, targetIsOwner } = outcome;
    if (change.action === 'grant' && changed) await notifyAdmin(ctx, 'role_granted', id, context.now);
    if (targetIsOwner) {
      if (change.action === 'revoke' && changed) await notifyAdmin(ctx, 'role_revoked', id, context.now);
      if (change.action === 'disable' && changed) await notifyAdmin(ctx, 'account_disabled', id, context.now);
      if (change.action === 'reset-totp') await notifyAdmin(ctx, 'totp_reset', id, context.now);
      if (change.action === 'set-password') await notifyAdmin(ctx, 'password_changed', id, context.now);
    }
    switch (change.action) {
      case 'grant':
        return {
          code: 0, inviteCode,
          message: `${changed ? `Đã cấp vai trò ${change.role} và đóng mọi phiên.` : `Tài khoản đã có vai trò ${change.role}.`}${inviteCode ? ` ${inviteMessage(inviteCode)}` : ''}`
        };
      case 'revoke':
        return { code: 0, message: changed ? `Đã thu vai trò ${change.role} và đóng mọi phiên quản trị.` : `Tài khoản không có vai trò ${change.role}.` };
      case 'enable':
        return { code: 0, message: changed ? 'Đã mở lại tài khoản quản trị.' : 'Tài khoản đang mở.' };
      case 'disable':
        return { code: 0, message: changed ? 'Đã khóa tài khoản quản trị và đóng mọi phiên.' : 'Tài khoản đã bị khóa từ trước.' };
      case 'unlock':
        return { code: 0, message: 'Đã gỡ khóa đăng nhập theo tên và tài khoản. Giới hạn theo IP tự hết hạn sau 15 phút.' };
      case 'reset-totp':
        return { code: 0, inviteCode, message: `Đã xóa mã 6 số và mã dự phòng, đồng thời đóng mọi phiên. ${inviteMessage(inviteCode!)}` };
      case 'set-password':
        return { code: 0, message: 'Đã đổi mật khẩu quản trị và đóng mọi phiên đang mở.' };
    }
  } catch (error) {
    if (!(error instanceof StaffChangeError)) throw error;
    return {
      code: 1,
      message: error.code === 'staff_last_owner' ? 'Phải giữ ít nhất một owner đang hoạt động.' : 'Không thể thay đổi tài khoản quản trị này.'
    };
  }
}

/** `--password-stdin`: đọc hết stdin, bỏ MỘT ký tự xuống dòng ở cuối (như `docker login --password-stdin`) */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(Buffer.from(c as Buffer));
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
}

/** Hỏi một dòng KHÔNG hiện ký tự (tắt echo của terminal) */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const done = (err?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      process.stdout.write('\n');
      if (err) reject(err);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done();
        if (ch === '\u0003' || ch === '\u0004') return done(new Error('Đã hủy.'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        // Phím mũi tên/Esc (chuỗi bắt đầu bằng ESC) và ký tự điều khiển khác: bỏ, không lặng lẽ đưa vào mật khẩu
        else if (ch === '\u001b') return;
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function promptPasswordTwice(): Promise<string> {
  const first = await promptHidden('Mật khẩu quản trị (không hiện ký tự): ');
  const second = await promptHidden('Gõ lại mật khẩu: ');
  if (first !== second) throw new Error('Hai lần gõ mật khẩu không khớp.');
  return first;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const provider = createDbProvider(config);
  let code = 1;
  try {
    if (!config.DATABASE_URL && !config.PGLITE_DIR.startsWith('memory://')) {
      console.warn('Lưu ý: đang dùng PGlite cục bộ — hãy chắc Gateway dev đã dừng (một thư mục dữ liệu chỉ một tiến trình mở).');
    }
    const argv = process.argv.slice(2);
    const result = await runAdminCli(argv, {
      readPassword: argv.includes('--password-stdin') ? readStdin : process.stdin.isTTY ? promptPasswordTwice : undefined,
      db: await provider.get(),
      mail: createMailProvider(config),
      mailDailyCap: config.MAIL_DAILY_CAP,
      mfaKey: config.ADMIN_MFA_KEY,
      pepper: config.AUTH_OTP_PEPPER
    });
    console.log(result.message);
    code = result.code;
  } catch (err) {
    console.error('Lỗi:', redactDbErrorText(err));
  } finally {
    await provider.close();
  }
  process.exit(code);
}

// Chạy như lệnh (không chạy khi test import)
const entry = process.argv[1];
if (entry) {
  try {
    if (realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) void main();
  } catch {
    /* không xác định được tệp chạy: coi như được import */
  }
}
