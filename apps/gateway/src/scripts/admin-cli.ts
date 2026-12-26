import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { EmailSchema, PASSWORD_MAX, StaffRoleSchema, UsernameSchema } from '@vietlearning/contracts/api';
import { loadConfig } from '../config.js';
import { createDbProvider, schema, type Db } from '../db/client.js';
import { redactDbErrorText } from '../lib/dbErrorRedact.js';
import { createMailProvider, type MailProvider } from '../services/mail/MailProvider.js';
import { sendAdminAlert } from '../services/admin/alerts.js';
import { createAdminAccount, findAdminAccount, setAdminDisabled, setAdminPassword } from '../services/admin/accounts.js';
import { insertAdminAudit, withAdminAudit } from '../services/admin/audit.js';
import { grantRole, getRoles, revokeRole } from '../services/admin/roles.js';
import { revokeAllSessions } from '../services/admin/sessions.js';
import { AdminCrypto } from '../services/admin/crypto.js';
import { issueInvite } from '../services/admin/invite.js';
import { adminRateKeys } from '../services/admin/rateKeys.js';
import { getTotpRow } from '../services/admin/totp.js';
import { hashPassword, isWeakAdminPassword } from '../services/auth/password.js';
import { RateCounters } from '../services/auth/rateCounter.js';

/**
 * CLI tài khoản quản trị (spec §5.4 + spec 2026-12-21 tách tài khoản quản trị) — KHÔNG có API hay biến môi trường nào tạo tài khoản
 * hay cấp quyền; chỉ ai chạy được lệnh này (có quyền vào DB) mới làm được.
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
 * - revoke: thu hết vai trò thì đóng luôn mọi phiên quản trị; reset-totp / set-password / disable: đóng mọi phiên.
 * - PGlite (dev): dừng Gateway trước khi chạy lệnh (một thư mục dữ liệu chỉ một tiến trình mở).
 * - Không in ra khóa/mật khẩu/mã (trừ mã mời, chỉ hiện một lần); tên đăng nhập là thứ người vận hành tự gõ nên được phép hiện lại.
 */
const Args = z.object({ username: UsernameSchema, role: StaffRoleSchema.optional(), email: EmailSchema.optional() });

/** Mật khẩu quản trị: dài hơn mật khẩu học (tài khoản quyền cao) */
export const ADMIN_PASSWORD_MIN = 12;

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

/** Kiểm mật khẩu quản trị; trả lý do từ chối hoặc null */
export function adminPasswordProblem(password: string, username: string): string | null {
  if (password.length < ADMIN_PASSWORD_MIN) return `Mật khẩu quản trị cần ít nhất ${ADMIN_PASSWORD_MIN} ký tự.`;
  if (password.length > PASSWORD_MAX) return `Mật khẩu quá dài (tối đa ${PASSWORD_MAX} ký tự).`;
  if (isWeakAdminPassword(password, username)) return 'Mật khẩu quá dễ đoán (phổ biến hoặc chứa tên đăng nhập). Chọn mật khẩu khác.';
  return null;
}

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

  if (command === 'create') {
    if (await findAdminAccount(ctx.db, username)) return { code: 1, message: 'Đã có tài khoản quản trị với tên này. Dùng admin:grant để thêm vai trò.' };
    if (!ctx.readPassword) return { code: 1, message: 'Không đọc được mật khẩu: chạy trong terminal (hỏi ẩn ký tự) hoặc dùng --password-stdin.' };
    const password = await ctx.readPassword();
    const problem = adminPasswordProblem(password, username);
    if (problem) return { code: 1, message: problem };
    const passwordHash = await hashPassword(password);
    // Tạo tài khoản + vai trò + mã mời + nhật ký trong MỘT transaction (id chỉ có sau khi tạo nên ghi nhật ký trực tiếp):
    // không bao giờ còn tài khoản có vai trò mà thiếu mã mời (rà kiến trúc 21/12/2026)
    const created = await ctx.db
      .transaction(async (tx) => {
        const id = await createAdminAccount(tx, { username, passwordHash, email: email ?? null }, now);
        if (!id) throw new AlreadyDone();
        await grantRole(tx, id, role!, null);
        const code = await issueInvite(tx, crypto!, id, now);
        await insertAdminAudit(tx, { actorUserId: null, actorKind: 'cli', action: 'account.create', targetType: 'admin_account', targetId: id, meta: { role } });
        return { id, code };
      })
      .catch((err: unknown) => {
        if (err instanceof AlreadyDone) return null;
        throw err;
      });
    if (!created) return { code: 1, message: 'Đã có tài khoản quản trị với tên này. Dùng admin:grant để thêm vai trò.' };
    const inviteCode = created.code;
    // Cảnh báo "được cấp vai trò" như admin:grant (spec §5.4), best effort
    if (ctx.mail) await sendAdminAlert(ctx.db, ctx.mail, { MAIL_DAILY_CAP: ctx.mailDailyCap ?? 450 }, 'role_granted', created.id, now).catch(() => undefined);
    return {
      code: 0,
      inviteCode,
      message: `Đã tạo tài khoản quản trị với vai trò ${role}. MÃ MỜI đăng ký mã 6 số (dùng một lần, hết hạn sau 24 giờ, chỉ hiện lần này): ${inviteCode}
Đăng nhập trang quản trị NGAY, nhập mã mời rồi đăng ký mã 6 số.`
    };
  }

  const account = await findAdminAccount(ctx.db, username);
  if (!account) return { code: 1, message: 'Không tìm thấy tài khoản quản trị với tên này (tạo bằng admin:create trước; tài khoản học không dùng được).' };
  const adminId = account.id;

  if (command === 'unlock') {
    if (!ctx.pepper) return { code: 1, message: 'Thiếu AUTH_OTP_PEPPER: cần đúng giá trị mà Gateway đang dùng để gỡ bộ đếm.' };
    const counters = new RateCounters(ctx.pepper);
    await counters.clear(ctx.db, adminRateKeys.name(username));
    await counters.clear(ctx.db, adminRateKeys.totpUser(adminId));
    return { code: 0, message: 'Đã gỡ khóa đăng nhập theo tên và theo tài khoản. (Bộ đếm theo IP của kẻ gõ sai không ảnh hưởng chủ app và tự hết sau 15 phút.)' };
  }

  if (command === 'set-password') {
    if (!ctx.readPassword) return { code: 1, message: 'Không đọc được mật khẩu: chạy trong terminal (hỏi ẩn ký tự) hoặc dùng --password-stdin.' };
    const password = await ctx.readPassword();
    const problem = adminPasswordProblem(password, username);
    if (problem) return { code: 1, message: problem };
    const passwordHash = await hashPassword(password);
    await withAdminAudit(
      ctx.db,
      { actorUserId: null, actorKind: 'cli', action: 'account.password', targetType: 'admin_account', targetId: adminId, meta: {} },
      async (tx) => {
        await setAdminPassword(tx, adminId, passwordHash, now);
        await revokeAllSessions(tx, adminId, now);
      }
    );
    return { code: 0, message: 'Đã đổi mật khẩu quản trị và đóng mọi phiên đang mở.' };
  }

  if (command === 'disable' || command === 'enable') {
    const disable = command === 'disable';
    if (Boolean(account.disabledAt) === disable) return { code: 0, message: disable ? 'Tài khoản đã bị khóa từ trước (không đổi gì).' : 'Tài khoản đang mở (không đổi gì).' };
    await withAdminAudit(
      ctx.db,
      { actorUserId: null, actorKind: 'cli', action: disable ? 'account.disable' : 'account.enable', targetType: 'admin_account', targetId: adminId, meta: {} },
      async (tx) => {
        await setAdminDisabled(tx, adminId, disable ? now : null);
        if (disable) await revokeAllSessions(tx, adminId, now);
      }
    );
    return { code: 0, message: disable ? 'Đã khóa tài khoản quản trị và đóng mọi phiên.' : 'Đã mở lại tài khoản quản trị.' };
  }

  if (command === 'grant') {
    const granted = await withAdminAudit(
      ctx.db,
      { actorUserId: null, actorKind: 'cli', action: 'role.grant', targetType: 'admin_account', targetId: adminId, meta: { role } },
      async (tx) => {
        const added = await grantRole(tx, adminId, role!, null);
        if (!added) throw new AlreadyDone();
        return true;
      }
    ).catch((err: unknown) => {
      if (err instanceof AlreadyDone) return false;
      throw err;
    });
    const confirmed = Boolean((await getTotpRow(ctx.db, adminId))?.confirmedAt);
    const inviteCode = confirmed ? undefined : await issueInvite(ctx.db, crypto!, adminId, now);
    if (!granted && !inviteCode) return { code: 0, message: `Tài khoản đã có vai trò ${role} (không đổi gì, không ghi nhật ký thêm).` };
    if (granted && ctx.mail) await sendAdminAlert(ctx.db, ctx.mail, { MAIL_DAILY_CAP: ctx.mailDailyCap ?? 450 }, 'role_granted', adminId, now).catch(() => undefined);
    const lead = granted ? `Đã cấp vai trò ${role}.` : `Tài khoản đã có vai trò ${role}; cấp MÃ MỜI mới (mã cũ vô hiệu).`;
    return {
      code: 0,
      inviteCode,
      message: inviteCode
        ? `${lead} MÃ MỜI đăng ký mã 6 số (dùng một lần, hết hạn sau 24 giờ, chỉ hiện lần này): ${inviteCode}
Đăng nhập quản trị NGAY, nhập mã mời rồi đăng ký mã 6 số.`
        : `${lead} Tài khoản đã có mã 6 số nên không cần mã mời.`
    };
  }

  if (command === 'revoke') {
    const result = await withAdminAudit(
      ctx.db,
      { actorUserId: null, actorKind: 'cli', action: 'role.revoke', targetType: 'admin_account', targetId: adminId, meta: { role } },
      async (tx) => {
        const removed = await revokeRole(tx, adminId, role!);
        if (!removed) throw new AlreadyDone();
        const left = await getRoles(tx, adminId);
        if (left.length === 0) await revokeAllSessions(tx, adminId, now);
        return left.length;
      }
    ).catch((err: unknown) => {
      if (err instanceof AlreadyDone) return null;
      throw err;
    });
    if (result === null) return { code: 0, message: `Tài khoản không có vai trò ${role} (không đổi gì).` };
    return { code: 0, message: `Đã thu vai trò ${role}${result === 0 ? ' (hết vai trò: đã đóng mọi phiên quản trị)' : ''}. Có hiệu lực ngay ở request kế tiếp.` };
  }

  // reset-totp
  const inviteCode = await withAdminAudit(
    ctx.db,
    { actorUserId: null, actorKind: 'cli', action: 'totp.reset', targetType: 'admin_account', targetId: adminId, meta: {} },
    async (tx) => {
      await tx.delete(schema.staffTotp).where(eq(schema.staffTotp.adminId, adminId));
      await revokeAllSessions(tx, adminId, now);
      // Mã mời mới trong CÙNG transaction: không có khoảng hở nơi chỉ cần mật khẩu là đăng ký lại được
      return issueInvite(tx, crypto!, adminId, now);
    }
  );
  return {
    code: 0,
    inviteCode,
    message: `Đã xóa mã 6 số + mã dự phòng và đóng mọi phiên quản trị. MÃ MỜI đăng ký lại (dùng một lần, hết hạn sau 24 giờ, chỉ hiện lần này): ${inviteCode}`
  };
}

class AlreadyDone extends Error {}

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
