import { IdentityError, type GoogleButtonOptions } from './identity.js';

interface GsiId {
  initialize(cfg: { client_id: string; nonce: string; callback: (r: { credential?: string }) => void }): void;
  renderButton(el: HTMLElement, opts: {
    type: 'standard'; theme: 'outline'; size: 'large'; text: 'continue_with';
    shape: 'rectangular'; logo_alignment: 'center'; width: number; locale: 'vi' | 'en';
  }): void;
}

const gsiId = () => (globalThis as { google?: { accounts?: { id?: GsiId } } }).google?.accounts?.id;
let gsiLoading: Promise<GsiId> | null = null;

function loadGsi(locale: GoogleButtonOptions['locale']): Promise<GsiId> {
  const ready = gsiId();
  if (ready) return Promise.resolve(ready);
  if (typeof document === 'undefined') return Promise.reject(new IdentityError('failed', 'Không có trình duyệt'));
  gsiLoading ??= new Promise<GsiId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://accounts.google.com/gsi/client?hl=${locale}`;
    script.async = true;
    const finish = (id?: GsiId) => {
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      if (id) {
        resolve(id);
      } else {
        script.remove();
        gsiLoading = null;
        reject(new IdentityError('failed', 'Không tải được nút đăng nhập Google'));
      }
    };
    const timer = setTimeout(finish, 10_000);
    script.onload = () => finish(gsiId());
    script.onerror = () => finish();
    document.head.appendChild(script);
  });
  return gsiLoading;
}

function readCredential(idToken?: string) {
  try {
    // Popup cũ có thể gọi callback mới. Đọc nonce trong token; Gateway kiểm chữ ký và nonce.
    const parts = idToken?.split('.');
    if (idToken && parts?.length === 3 && parts.every((part) => /^[\w-]+$/.test(part))) {
      const bytes = Uint8Array.from(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const { nonce } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (typeof nonce === 'string' && nonce.trim()) return { idToken, nonce };
    }
  } catch {
    // Payload hỏng.
  }
  return new IdentityError('failed', 'Google không trả token hợp lệ có nonce');
}

export async function renderButton(el: HTMLElement, clientId: string, { nonce, locale, width, signal, onCredential }: GoogleButtonOptions): Promise<void> {
  if (signal?.aborted) return;
  const gsi = await loadGsi(locale);
  if (signal?.aborted) return;
  // Giữ popup mặc định: Google chưa mô tả cách lùi cho trình duyệt không hỗ trợ nút FedCM.
  gsi.initialize({
    client_id: clientId,
    nonce,
    callback: ({ credential }) => {
      if (!signal?.aborted) onCredential(readCredential(credential));
    }
  });
  el.replaceChildren();
  gsi.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', logo_alignment: 'center', width: Math.min(400, width), locale });
}

