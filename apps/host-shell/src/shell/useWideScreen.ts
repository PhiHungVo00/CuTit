import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 591px)';

function subscribe(cb: () => void) {
  const mq = window.matchMedia?.(QUERY);
  mq?.addEventListener?.('change', cb);
  return () => mq?.removeEventListener?.('change', cb);
}

/** Màn rộng (≥591px, cùng ngưỡng với khung trái của thanh tab): bài học/kiểm tra/nhập vai/tin nhắn giữ khung trái */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches ?? false, () => false);
}
