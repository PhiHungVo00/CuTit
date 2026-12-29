/** Chỗ cần rọi sáng trong hướng dẫn (5 tab và bài đang mở), như các selector trong `LearnerSpotlight.tsx` của web. */
import type { TabId } from './TabBar';

export interface Box { x: number; y: number; width: number; height: number }
interface Measurable { measureInWindow(callback: (x: number, y: number, width: number, height: number) => void): void }
export type TourTargetId = `tab:${TabId}` | 'lesson';

const nodes = new Map<TourTargetId, Measurable>();
const refs = new Map<TourTargetId, (node: unknown) => void>();
let lesson: { path: string; reveal(): void } | undefined;

/** Ref ổn định cho từng mục, dùng trực tiếp trong JSX. */
export function tourTarget(id: TourTargetId): (node: unknown) => void {
  let ref = refs.get(id);
  if (!ref) {
    ref = node => {
      if (node && typeof (node as Measurable).measureInWindow === 'function') nodes.set(id, node as Measurable);
      else nodes.delete(id);
    };
    refs.set(id, ref);
  }
  return ref;
}

export function setTourLesson(next: typeof lesson): void { lesson = next; }
export const tourLesson = () => lesson;

export function measureTourTarget(id: TourTargetId): Promise<Box | null> {
  const node = nodes.get(id);
  if (!node) return Promise.resolve(null);
  return new Promise(resolve => node.measureInWindow((x, y, width, height) =>
    resolve(width > 0 && height > 0 ? { x, y, width, height } : null)));
}

/** Cùng cách đặt hộp chữ với `placeTourTip` của web trên màn dọc: dưới mục được rọi, không đủ chỗ thì ở trên. */
export function placeTourTip(view: { top: number; bottom: number }, target: Box | null, height: number): number {
  const min = view.top + 10;
  const max = view.bottom - 10 - height;
  const y = !target ? (min + max) / 2
    : view.bottom - 10 - target.y - target.height - 12 >= height ? target.y + target.height + 12
      : target.y - 12 - height;
  return Math.max(min, Math.min(Math.max(min, max), y));
}
