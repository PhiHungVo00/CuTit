/**
 * Đưa phản hồi và nút Tiếp vào khung nhìn mà không lấy focus.
 * CSS scroll-behavior không chặn một lệnh JS yêu cầu scroll mượt rõ ràng.
 */
export function scrollExerciseFeedback(element: HTMLElement | null): void {
  if (!element) return;
  const root = element.ownerDocument;
  const reduce = root.documentElement.dataset.reducedMotion === 'true' ||
    root.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  element.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'instant' : 'smooth' });
}
