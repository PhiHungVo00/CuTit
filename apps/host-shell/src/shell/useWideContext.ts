import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 811px)';

function subscribe(cb: () => void) {
  const mq = window.matchMedia?.(QUERY);
  mq?.addEventListener?.('change', cb);
  return () => mq?.removeEventListener?.('change', cb);
}

/** Từ 811px bản bàn giao hiện cột phải "Nhịp học hôm nay" (dưới đó ẩn) */
export function useWideContext(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches ?? false, () => false);
}
