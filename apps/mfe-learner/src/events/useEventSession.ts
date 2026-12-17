import { useEffect, useState } from 'react';
import type { RequestTokenProvider } from '@vietlearning/api-client';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';

export type EventSession = { getToken: RequestTokenProvider; signal: AbortSignal };

// Không tạo khách. Cố định cả lần thử lại 401 vào tài khoản đã chọn. Hủy đọc/ghi khi rời màn.
export function useEventSession() {
  const [value, set] = useState<EventSession | null>(null);
  useEffect(() => {
    const auth = getAuthSession();
    let controller: AbortController | undefined;
    let closed = false;
    let viewer: string | undefined;
    function stop() {
      controller?.abort();
      set(null);
    }
    async function open() {
      stop();
      if (closed || document.hidden || !navigator.onLine) return;
      const { signal } = controller = new AbortController();
      const owner = await auth.info().catch(() => null);
      if (signal.aborted || owner?.kind !== 'account') return;
      // Dữ liệu của trang đang mở thuộc người ban đầu. Không đọc lại dưới tài khoản khác.
      if (viewer && owner.userId !== viewer) return;
      viewer = owner.userId;
      set({ signal, getToken: token => auth.getAccountToken(owner.userId, token) });
    }
    const unsub = auth.onUserChange(() => { closed = true; stop(); });
    const storage = (e: StorageEvent) => {
      if (e.key === AUTH_STORAGE_KEY || e.key === null) void open();
    };
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', open);
    window.addEventListener('pagehide', stop);
    window.addEventListener('pageshow', open);
    window.addEventListener('offline', stop);
    window.addEventListener('online', open);
    void open();
    return () => {
      closed = true;
      controller?.abort();
      unsub();
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', open);
      window.removeEventListener('pagehide', stop);
      window.removeEventListener('pageshow', open);
      window.removeEventListener('offline', stop);
      window.removeEventListener('online', open);
    };
  }, []);
  return value;
}
