/**
 * Cầu nối đăng nhập Google → ID token (dự án 3, Task 6). Gateway kiểm token bằng JWKS; client KHÔNG giữ secret.
 *
 * - Android/iOS: Credential Manager qua plugin `@capgo/capacitor-social-login` 7.19.0 (MIT, hỗ trợ Capacitor 7;
 *   các bản 7.19.1+ đổi sang MPL-2.0 nên ghim đúng 7.19.0). Nạp LƯỜI để không vào gói tải đầu.
 * - Web: Google Identity Services (`accounts.google.com/gsi/client`) nạp lười khi mở biểu mẫu đăng nhập.
 * - Chưa cấu hình OAuth client (`configureGoogleIdentity({ webClientId })` từ biến build) ⇒ `isGoogleSignInAvailable()`
 *   là false (giao diện ẩn nút) và `getGoogleIdToken` ném IdentityError('not_configured') — app không sập.
 * Nonce do Gateway cấp (một lần) và được Google ký vào ID token.
 */
import { Capacitor } from '@capacitor/core';

export type IdentityErrorCode = 'not_configured' | 'cancelled' | 'no_account' | 'failed';
export class IdentityError extends Error {
  constructor(
    public readonly code: IdentityErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'IdentityError';
  }
}

let webClientId: string | undefined;
let nativeReady: Promise<void> | null = null;

/** Host gọi một lần lúc khởi động với Web client ID (public, không phải secret). Rỗng/thiếu = tắt Google */
export function configureGoogleIdentity(cfg: { webClientId?: string | null }): void {
  const id = cfg.webClientId?.trim() || undefined;
  if (id !== webClientId) nativeReady = null;
  webClientId = id;
}

export function isGoogleSignInAvailable(): boolean {
  return Boolean(webClientId);
}

/** Nhận ID token Google gắn với `nonce`. Ném IdentityError('cancelled') khi người dùng đóng hộp chọn tài khoản */
export async function getGoogleIdToken(nonce: string): Promise<string> {
  if (!webClientId) throw new IdentityError('not_configured', 'Đăng nhập Google chưa được cấu hình');
  if (!Capacitor.isNativePlatform()) throw new IdentityError('failed', 'Trên web, hãy dùng nút đăng nhập của Google');
  return nativeIdToken(webClientId, nonce);
}

// ---------------- Native (Credential Manager) ----------------

async function nativeIdToken(clientId: string, nonce: string): Promise<string> {
  try {
    const { SocialLogin } = await import('@capgo/capacitor-social-login');
    nativeReady ??= SocialLogin.initialize({ google: { webClientId: clientId } });
    await nativeReady;
    const res = await SocialLogin.login({ provider: 'google', options: { nonce } });
    const r = res.result;
    if (r.responseType !== 'online' || !r.idToken) throw new IdentityError('failed', 'Google không trả ID token');
    return r.idToken;
  } catch (err) {
    nativeReady = null;
    if (err instanceof IdentityError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    const code = /no credential/i.test(msg) ? 'no_account' : /cancel|dismiss/i.test(msg) ? 'cancelled' : 'failed';
    throw new IdentityError(code, msg);
  }
}

export function usesGoogleRenderedButton(): boolean {
  return Boolean(webClientId) && !Capacitor.isNativePlatform();
}

export interface GoogleButtonOptions {
  nonce: string;
  locale: 'vi' | 'en';
  width: number;
  signal?: AbortSignal;
  onCredential(result: { idToken: string; nonce: string } | IdentityError): void;
}

export async function renderGoogleButton(el: HTMLElement, options: GoogleButtonOptions): Promise<void> {
  if (!webClientId || !usesGoogleRenderedButton()) throw new IdentityError('not_configured', 'Nút Google web chưa được cấu hình');
  const clientId = webClientId;
  const { renderButton } = await import('./googleButton.js');
  await renderButton(el, clientId, options);
}
