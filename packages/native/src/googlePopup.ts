import { IdentityError } from './identity.js';

/**
 * Web: mở luồng OAuth Google trong popup đã mở sẵn, nhận ID token qua BroadcastChannel.
 * `state` ngẫu nhiên chống giả mạo; popup bị đóng => chờ 1 giây (tin có thể tới ngay trước lúc đóng) rồi hủy.
 */
export function requestIdToken(popup: Window, clientId: string, nonce: string): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const state = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const channel = new BroadcastChannel('becutit-google');
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (act: () => void): void => {
      if (settled) return;
      settled = true;
      clearInterval(ticker);
      clearTimeout(closeTimer);
      channel.close();
      if (!popup.closed) popup.close();
      act();
    };
    // Gắn onmessage TRƯỚC khi điều hướng popup
    channel.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as { state?: unknown; idToken?: unknown; error?: unknown } | null;
      if (!msg || msg.state !== state) return;
      const idToken = typeof msg.idToken === 'string' ? msg.idToken : undefined;
      const error = typeof msg.error === 'string' ? msg.error : undefined;
      if (idToken) finish(() => resolve(idToken));
      else finish(() => reject(new IdentityError(error === 'access_denied' ? 'cancelled' : 'failed', 'Google không trả ID token')));
    };
    ticker = setInterval(() => {
      if (!popup.closed) return;
      closeTimer ??= setTimeout(() => finish(() => reject(new IdentityError('cancelled', 'Người dùng đóng cửa sổ Google'))), 1000);
    }, 500);
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'id_token',
      scope: 'openid email',
      nonce,
      state,
      prompt: 'select_account',
      redirect_uri: `${location.origin}/google-callback`
    });
    popup.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  });
}
