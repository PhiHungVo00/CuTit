/**
 * Chạy `run` đúng một lần sau lần vẽ đầu (FCP) thật: PerformanceObserver 'paint' với buffered
 * (FCP đã xảy ra trước khi đăng ký vẫn được giao), hẹn giờ dự phòng 3000 ms khi tab hiện
 * (tab ẩn không bao giờ có frame vẽ nên hẹn 0 ms; không có PerformanceObserver cũng chạy ngay).
 * Trả hàm hủy: hủy trước khi chạy thì `run` không bao giờ chạy. Khác 2×requestAnimationFrame:
 * tab ẩn không chạy rAF và rAF có thể chạy trước khi trình duyệt kịp vẽ.
 */
export function afterPaint(run: () => void): () => void {
  let observer: PerformanceObserver | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const stop = () => {
    clearTimeout(timer);
    observer?.disconnect();
  };
  const fire = () => {
    if (done) return;
    done = true;
    stop();
    run();
  };
  try {
    observer = new PerformanceObserver((list) => {
      if (list.getEntriesByType('paint').some((entry) => entry.name === 'first-contentful-paint')) fire();
    });
    observer.observe({ type: 'paint', buffered: true });
  } catch {
    observer = undefined;
  }
  timer = setTimeout(fire, observer && document.visibilityState !== 'hidden' ? 3000 : 0);
  return () => {
    done = true;
    stop();
  };
}
