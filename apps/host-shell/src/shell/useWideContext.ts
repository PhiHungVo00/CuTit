import { useSyncExternalStore } from 'react';

/** Màn có chiều rộng ≥ minPx (media query, theo dõi đổi cỡ): 591px = bố cục rộng, 811px = hiện cột phải "Nhịp học hôm nay" */
export function useMinWidth(minPx: number): boolean {
  const mq = () => window.matchMedia?.(`(min-width: ${minPx}px)`);
  return useSyncExternalStore(
    (cb) => {
      const m = mq();
      m?.addEventListener('change', cb);
      return () => m?.removeEventListener('change', cb);
    },
    () => !!mq()?.matches,
    () => false
  );
}
