/**
 * Đưa nội dung vào khung nhìn mà không lấy focus và tôn trọng cả hai nguồn giảm chuyển động.
 * CSS scroll-behavior không chặn một lệnh JS yêu cầu scroll mượt rõ ràng.
 */
export function scrollWithMotionPreference(element: HTMLElement | null | undefined, block: ScrollLogicalPosition): void {
  if (!element) return;
  const root = element.ownerDocument;
  const reduce = root.documentElement.dataset.reducedMotion === 'true' ||
    root.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  element.scrollIntoView?.({ block, behavior: reduce ? 'instant' : 'smooth' });
}

/** Đưa phản hồi và nút Tiếp vào khung nhìn mà không lấy focus. */
export function scrollExerciseFeedback(element: HTMLElement | null): void {
  scrollWithMotionPreference(element, 'nearest');
}
