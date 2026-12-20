import { useEffect, useState } from 'react';

/**
 * true sau khi màn vừa gắn đã vẽ xong một khung (requestAnimationFrame rồi một tác vụ mới).
 * Dùng cho phần phụ nạp lười (bảng chào, thanh học tập): nạp và vẽ chúng sau lần vẽ đầu để không giữ khung
 * đầu tiên của màn Học. Lighthouse cộng mọi tác vụ có bố cục trước lúc LCP thật xảy ra.
 */
export function useAfterFirstFrame(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, []);
  return ready;
}
