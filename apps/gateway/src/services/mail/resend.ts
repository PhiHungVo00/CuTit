import type { MailProvider } from './MailProvider.js';

export interface ResendCredentials {
  /** khóa quyền "Sending access" — chỉ ở biến môi trường server */
  apiKey: string;
  /** phải thuộc tên miền đã xác minh trong Resend */
  from: string;
}

/**
 * MAIL_PROVIDER=resend — gọi thẳng HTTPS, không thêm thư viện. Có hạn giờ để request không treo khi Resend chậm.
 * Thông báo lỗi chỉ có mã HTTP: phần thân Resend trả về có thể nhắc lại địa chỉ người nhận.
 */
export class ResendMailProvider implements MailProvider {
  readonly name = 'resend';

  constructor(private readonly creds: ResendCredentials, private readonly opts: { baseUrl?: string; timeoutMs?: number } = {}) {}

  available(): boolean {
    return true;
  }

  async send(to: string, subjectVi: string, subjectEn: string, body: string): Promise<void> {
    const res = await fetch(`${this.opts.baseUrl ?? 'https://api.resend.com'}/emails`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.creds.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: this.creds.from, to: [to], subject: `${subjectVi} / ${subjectEn}`, text: body }),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000)
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`Resend từ chối gửi thư: HTTP ${res.status}`);
  }
}
