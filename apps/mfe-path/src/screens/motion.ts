/** Hoạt ảnh trong lộ trình theo cả cài đặt của máy lẫn công tắc trong app. */
export function move(element: Element, frames: Keyframe[], duration: number) {
  if (document.documentElement.dataset.reducedMotion === 'true'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  return element.animate?.(frames, { duration, easing: 'ease-out' });
}
