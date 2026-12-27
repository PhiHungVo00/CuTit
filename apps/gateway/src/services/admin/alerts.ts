import { redactDbErrorText } from '../../lib/dbErrorRedact.js';
import { errCode } from '../monitoring/errorReporter.js';
import { eq } from 'drizzle-orm';
import type { GatewayConfig } from '../../config.js';
import { schema, type Db, type DbProvider } from '../../db/client.js';
import type { Clock } from '../../pipeline/QuotaStore.js';
import { refundMailQuota, tryConsumeMailQuota } from '../mail/dailyCap.js';
import type { MailProvider } from '../mail/MailProvider.js';

/**
 * Cảnh báo email cho chủ app (spec §5.4): đăng nhập quản trị thành công, sai mã 6 số quá 5 lần, cấp vai trò mới.
 * - Gửi về `admin_accounts.email` (có thể đặt qua `admin:create --email` trên máy chủ hoặc do `owner` nhập qua
 *   `POST /admin/v1/staff` — email tạo qua web CHƯA được xác minh); không có email hoặc `MAIL_PROVIDER=none` => bỏ qua.
 * - Chạy NỀN, không bao giờ làm hỏng hay làm chậm đăng nhập; lỗi gửi chỉ thành cảnh báo trong log (không có địa chỉ/nội dung).
 * - Tính vào trần thư/ngày chung (MAIL_DAILY_CAP) như mọi thư khác của app.
 * - Nội dung KHÔNG chứa IP, tên đăng nhập, mã hay token: chỉ nói chuyện gì xảy ra và lúc nào (giờ UTC).
 */
export type AdminAlertKind =
  | 'login'
  | 'totp_failures'
  | 'role_granted'
  | 'role_revoked'
  | 'account_disabled'
  | 'password_changed'
  | 'totp_reset';

interface Warn {
  warn: (obj: unknown, msg?: string) => void;
}

function message(kind: AdminAlertKind, at: Date): { subjectVi: string; subjectEn: string; body: string } {
  const when = at.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const text = {
    login: {
      vi: 'Có đăng nhập vào trang quản trị Bé Cu Tít',
      en: 'Sign-in to the Bé Cu Tít admin site',
      detailVi: 'Vừa có một lần đăng nhập thành công vào trang quản trị bằng tài khoản của bạn.',
      detailEn: 'There was a successful sign-in to the admin site with your account.'
    },
    totp_failures: {
      vi: 'Cảnh báo: nhập sai mã 6 số trang quản trị nhiều lần',
      en: 'Alert: repeated wrong 6-digit codes on the admin site',
      detailVi: 'Có người nhập sai mã 6 số (hoặc mã dự phòng) của tài khoản quản trị nhiều lần liên tiếp; hệ thống đã tạm khóa thử tiếp.',
      detailEn: 'Someone entered a wrong 6-digit (or backup) code for the admin account several times; further attempts are temporarily blocked.'
    },
    role_granted: {
      vi: 'Tài khoản của bạn vừa được cấp quyền quản trị',
      en: 'Your account was just granted admin access',
      detailVi: 'Tài khoản của bạn vừa được cấp một vai trò quản trị.',
      detailEn: 'Your account was just granted an admin role.'
    },
    role_revoked: {
      vi: 'Cảnh báo: vai trò của tài khoản quản trị vừa bị thu hồi',
      en: 'Alert: a role was revoked from your admin account',
      detailVi: 'Một vai trò quản trị vừa bị thu hồi khỏi tài khoản của bạn và mọi phiên đã bị đóng.',
      detailEn: 'A role was revoked from your admin account and all sessions were closed.'
    },
    account_disabled: {
      vi: 'Cảnh báo: tài khoản quản trị của bạn vừa bị tắt',
      en: 'Alert: your admin account was disabled',
      detailVi: 'Tài khoản quản trị của bạn vừa bị vô hiệu hóa và mọi phiên đã bị đóng.',
      detailEn: 'Your admin account was disabled and all sessions were closed.'
    },
    password_changed: {
      vi: 'Cảnh báo: mật khẩu tài khoản quản trị vừa bị đổi',
      en: 'Alert: your admin account password was changed',
      detailVi: 'Mật khẩu tài khoản quản trị của bạn vừa được đặt lại và mọi phiên đã bị đóng.',
      detailEn: 'Your admin account password was reset and all sessions were closed.'
    },
    totp_reset: {
      vi: 'Cảnh báo: mã 6 số (TOTP) quản trị vừa bị đặt lại',
      en: 'Alert: your admin 6-digit code (TOTP) was reset',
      detailVi: 'Mã 6 số và mã dự phòng của tài khoản quản trị vừa bị xóa, mọi phiên đã bị đóng và mã mời mới đã được tạo.',
      detailEn: 'Your admin 6-digit code and backup codes were cleared, all sessions were closed, and a new invite code was created.'
    }
  }[kind];
  return {
    subjectVi: text.vi,
    subjectEn: text.en,
    body: `${text.detailVi}\n${text.detailEn}\n\nThời điểm / Time: ${when}\n\nNếu không phải bạn / If this was not you: đổi mật khẩu ngay và chạy admin:reset-totp trên máy chủ.`
  };
}

/** Gửi một cảnh báo (chờ xong). Dùng trực tiếp ở CLI; trong Gateway dùng AdminAlerts.notify (nền). */
export async function sendAdminAlert(
  d: Db,
  mail: MailProvider,
  config: Pick<GatewayConfig, 'MAIL_DAILY_CAP'>,
  kind: AdminAlertKind,
  userId: string,
  now: Date,
  log?: Warn
): Promise<boolean> {
  if (!mail.available()) return false;
  const a = schema.adminAccounts;
  const [row] = await d.select({ email: a.email }).from(a).where(eq(a.id, userId));
  if (!row?.email) return false;
  if (!(await tryConsumeMailQuota(d, config.MAIL_DAILY_CAP, now))) return false;
  const m = message(kind, now);
  try {
    await mail.send(row.email, m.subjectVi, m.subjectEn, m.body);
    return true;
  } catch (err) {
    await refundMailQuota(d, now).catch(() => undefined);
    log?.warn({ mail: mail.name, kind, code: errCode(err), report: true }, 'gửi cảnh báo quản trị thất bại');
    return false;
  }
}

export class AdminAlerts {
  private readonly pending = new Set<Promise<unknown>>();

  constructor(
    private readonly db: DbProvider,
    private readonly mail: MailProvider,
    private readonly dailyCap: () => Promise<number>,
    private readonly clock: Clock,
    private readonly log?: Warn
  ) {}

  /** Theo dõi một việc nền (gửi thư, ghi nhật ký đăng nhập sai) để `flush()` chờ được; lỗi chỉ thành cảnh báo */
  track(work: () => Promise<unknown>, what: string): void {
    const p: Promise<unknown> = work()
      .catch((err: unknown) => this.log?.warn({ err: redactDbErrorText(err), what, code: errCode(err), report: true }, 'admin background task failed'))
      .finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  notify(kind: AdminAlertKind, userId: string): void {
    if (!this.mail.available()) return;
    this.track(async () => {
      const cap = await this.dailyCap();
      return sendAdminAlert(await this.db.get(), this.mail, { MAIL_DAILY_CAP: cap }, kind, userId, this.clock(), this.log);
    }, `alert:${kind}`);
  }

  async flush(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
}
