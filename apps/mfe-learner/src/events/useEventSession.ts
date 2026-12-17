import { useEffect, useState } from 'react';
import type { RequestTokenProvider } from '@vietlearning/api-client';
import { getAuthSession } from '@vietlearning/api-client/session';

export type EventSession = { getToken: RequestTokenProvider; signal: AbortSignal };

// Không tạo khách. Cố định cả lần thử lại 401 vào tài khoản đã chọn. Hủy đọc/ghi khi rời màn.
export function useEventSession() {
  const [value, set] = useState<EventSession | null>(null);
  useEffect(() => {
    const auth = getAuthSession();
    let controller: AbortController | undefined;
    let closed = false;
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
      set({ signal, getToken: token => auth.getAccountToken(owner.userId, token) });
    }
    const unsub = auth.onUserChange(() => { closed = true; stop(); });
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
      document.removeEventListener('visibilitychange', open);
      window.removeEventListener('pagehide', stop);
      window.removeEventListener('pageshow', open);
      window.removeEventListener('offline', stop);
      window.removeEventListener('online', open);
    };
  }, []);
  return value;
}
