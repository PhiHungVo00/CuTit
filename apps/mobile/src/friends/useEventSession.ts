/**
 * Phiên tài khoản cho bảng điểm V3 sự kiện nhóm — chuyển từ
 * `apps/mfe-learner/src/events/useEventSession.ts`.
 * Không tạo khách. Cố định cả lần thử lại 401 vào tài khoản đã chọn. Hủy khi rời màn hoặc nền.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { RequestTokenProvider } from '@vietlearning/api-client';
import { session } from '../auth/session';

export type EventSession = {
  getToken: RequestTokenProvider;
  signal: AbortSignal;
};

export function useEventSession(): EventSession | null {
  const [value, setValue] = useState<EventSession | null>(null);

  useEffect(() => {
    let controller: AbortController | undefined;
    let closed = false;
    let viewer: string | undefined;

    function stop() {
      controller?.abort();
      setValue(null);
    }

    async function open() {
      stop();
      if (closed || AppState.currentState !== 'active') return;
      const next = new AbortController();
      controller = next;
      const { signal } = next;
      const owner = await session.info().catch(() => null);
      if (signal.aborted || owner?.kind !== 'account') return;
      // Dữ liệu của trang đang mở thuộc người ban đầu. Không đọc lại dưới tài khoản khác.
      if (viewer && owner.userId !== viewer) return;
      viewer = owner.userId;
      setValue({
        signal,
        getToken: token => session.getAccountToken(owner.userId, token),
      });
    }

    const unsub = session.onUserChange(() => {
      closed = true;
      stop();
    });
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') void open();
      else stop();
    });

    void open();

    return () => {
      closed = true;
      controller?.abort();
      unsub();
      appSub.remove();
    };
  }, []);

  return value;
}
