/** Chỗ cần rọi sáng và cuộn tới đích trong hướng dẫn (khớp `LearnerSpotlight.tsx` + `tourGeometry.ts` của web). */
import { useCallback, useEffect, useRef, type ComponentRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';
import type { TabId } from './TabBar';

export interface Box { x: number; y: number; width: number; height: number }
export interface TipSize { width: number; height: number }
interface Measurable {
  measureInWindow(callback: (x: number, y: number, width: number, height: number) => void): void;
}
export interface TourScroller {
  scrollTo(y: number): void;
  getScrollY(): number;
  measureViewport(): Promise<Box | null>;
}

export type PageTourTargetId =
  | 'home-map'
  | 'home-guide'
  | 'home-lesson'
  | 'practice-review'
  | 'phat-am'
  | 'ghep-cau'
  | 'chat-write'
  | 'chat-suggestions'
  | 'chat-tools'
  | 'friends-find'
  | 'friends-inbox'
  | 'friends-invite'
  | 'friends-compete'
  | 'profile-progress'
  | 'profile-settings'
  | 'review-intro'
  | 'review-cards'
  | 'review-mistakes'
  | 'review-tones'
  | 'tone-pick'
  | 'tone-listen'
  | 'tone-record'
  | 'sentence-prompt'
  | 'sentence-words'
  | 'sentence-build'
  | 'honorific-people'
  | 'honorific-example'
  | 'honorific-table'
  | 'roleplay-intro'
  | 'roleplay-start'
  | 'lesson-progress'
  | 'lesson-activity';

export type TourTargetId = `tab:${TabId}` | PageTourTargetId;

const MARGIN = 10;
const GAP = 12;
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, x));

const nodes = new Map<TourTargetId, Measurable>();
const refs = new Map<TourTargetId, (node: unknown) => void>();
const scrollers = new Map<TourTargetId, TourScroller>();
const savedScrolls = new Map<TourScroller, number>();
const revealers = new Map<TourTargetId, () => void>();
let lesson: { path: string; reveal(): void } | undefined;
let activeDismiss: (() => void) | null = null;

/** Ref ổn định cho từng mục, dùng trực tiếp trong JSX. */
export function tourTarget(id: TourTargetId): (node: unknown) => void {
  let ref = refs.get(id);
  if (!ref) {
    ref = node => {
      if (node && typeof (node as Measurable).measureInWindow === 'function') {
        nodes.set(id, node as Measurable);
      } else {
        nodes.delete(id);
      }
    };
    refs.set(id, ref);
  }
  return ref;
}

export function setTourLesson(next: typeof lesson): void {
  lesson = next;
}
export const tourLesson = () => lesson;

export function setTourTargetRevealer(id: TourTargetId, reveal?: () => void): void {
  if (reveal) revealers.set(id, reveal);
  else revealers.delete(id);
}

export function setTourTargetScroller(ids: readonly TourTargetId[], scroller: TourScroller): () => void {
  for (const id of ids) scrollers.set(id, scroller);
  return () => {
    for (const id of ids) {
      if (scrollers.get(id) === scroller) scrollers.delete(id);
    }
    savedScrolls.delete(scroller);
  };
}

export function hasTourTarget(id: TourTargetId): boolean {
  return nodes.has(id);
}

export function setActiveTourDismiss(fn: (() => void) | null): void {
  activeDismiss = fn;
}

/** Đóng tour đang mở khi bấm nút Back trên Android. */
export function dismissActiveTour(): boolean {
  if (!activeDismiss) return false;
  activeDismiss();
  return true;
}

function measureNode(node: Measurable | null | undefined): Promise<Box | null> {
  if (!node || typeof node.measureInWindow !== 'function') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      node.measureInWindow((x, y, width, height) => {
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
          resolve(null);
          return;
        }
        resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
      });
    } catch {
      resolve(null);
    }
  });
}

export function measureTourTarget(id: TourTargetId): Promise<Box | null> {
  return measureNode(nodes.get(id));
}

/** Lỗ sáng luôn nằm trong phần màn hình đang thấy (khớp `tourGeometry.ts` của web). */
export function spotlightBox(target: Box, view: Box, pad = 5): Box | null {
  const x = Math.max(view.x, target.x);
  const y = Math.max(view.y, target.y);
  const right = Math.min(view.x + view.width, target.x + target.width);
  const bottom = Math.min(view.y + view.height, target.y + target.height);
  if (right <= x || bottom <= y) return null;
  const leftPadded = Math.max(view.x, x - pad);
  const topPadded = Math.max(view.y, y - pad);
  return {
    x: leftPadded,
    y: topPadded,
    width: Math.min(view.x + view.width, right + pad) - leftPadded,
    height: Math.min(view.y + view.height, bottom + pad) - topPadded,
  };
}

/**
 * Cuộn đích vào giữa vùng nhìn nếu đang khuất hoặc bị cắt quá nửa (như `LearnerSpotlight.tsx` của web).
 * Trả về `true` nếu vừa cuộn để bộ máy chờ ổn định rồi đo lại.
 */
export async function revealTourTarget(
  id: TourTargetId,
  box: Box,
  view: Box,
  origin: { x: number; y: number } = { x: 0, y: 0 },
): Promise<boolean> {
  const scroller = scrollers.get(id);
  const measured = scroller ? await scroller.measureViewport() : null;
  // `box` và `view` tính theo lớp phủ; khung cuộn đo theo cửa sổ (lệch khi có dải thông báo phía trên).
  const viewport = measured ? { ...measured, x: measured.x - origin.x, y: measured.y - origin.y } : null;
  const clip = viewport ? spotlightBox(viewport, view, 0) : view;
  const clipped = clip ? spotlightBox(box, clip, 0) : null;
  const needsScroll =
    !clipped ||
    clipped.height + 1 < Math.min(box.height, (clip?.height ?? view.height) / 2) ||
    clipped.width + 1 < Math.min(box.width, (clip?.width ?? view.width) / 2);
  if (!needsScroll) return false;

  const customReveal = revealers.get(id);
  if (scroller) {
    if (!savedScrolls.has(scroller)) savedScrolls.set(scroller, scroller.getScrollY());
    if (customReveal) {
      customReveal();
      return true;
    }
    const targetCenter = box.y + box.height / 2;
    const refBox = clip ?? view;
    const viewCenter = refBox.y + refBox.height / 2;
    const nextY = Math.max(0, scroller.getScrollY() + targetCenter - viewCenter);
    scroller.scrollTo(nextY);
    return true;
  }
  if (customReveal) {
    customReveal();
    return true;
  }
  return false;
}

export function restoreTourScrolls(): void {
  for (const [scroller, y] of savedScrolls) {
    try {
      scroller.scrollTo(y);
    } catch {
      /* màn đã đóng */
    }
  }
  savedScrolls.clear();
}

/**
 * Đăng ký `ScrollView` của màn để hướng dẫn tự cuộn tới đích ngoài khung nhìn và trả lại vị trí khi đóng.
 */
export function useTourScroll(ids: readonly TourTargetId[]) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollYRef = useRef(0);
  const idsKey = ids.join(',');

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollYRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  useEffect(() => {
    const list = idsKey ? (idsKey.split(',') as TourTargetId[]) : [];
    if (!list.length) return;
    const scroller: TourScroller = {
      scrollTo: y => scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: false }),
      getScrollY: () => scrollYRef.current,
      measureViewport: () => measureNode(scrollRef.current as unknown as Measurable | null),
    };
    return setTourTargetScroller(list, scroller);
  }, [idsKey]);

  return { scrollRef, onScroll, scrollYRef };
}

/**
 * Cùng cách đặt hộp chữ với `placeTourTip` của web; giữ overload cũ `{ top, bottom }` cho các kiểm thử cũ.
 */
export function placeTourTip(view: Box, target: Box | null, tip: TipSize): Box;
export function placeTourTip(view: { top: number; bottom: number }, target: Box | null, height: number): number;
export function placeTourTip(
  view: Box | { top: number; bottom: number },
  target: Box | null,
  tip: TipSize | number,
): Box | number {
  if (typeof tip === 'number') {
    const v = view as { top: number; bottom: number };
    const min = v.top + MARGIN;
    const max = v.bottom - MARGIN - tip;
    const y = !target
      ? (min + max) / 2
      : v.bottom - MARGIN - target.y - target.height - GAP >= tip
        ? target.y + target.height + GAP
        : target.y - GAP - tip;
    return Math.max(min, Math.min(Math.max(min, max), y));
  }
  const v = view as Box;
  const minX = v.x + MARGIN;
  const minY = v.y + MARGIN;
  const right = v.x + v.width - MARGIN;
  const bottom = v.y + v.height - MARGIN;
  const width = Math.min(tip.width, Math.max(0, right - minX));
  const fitHeight = Math.min(tip.height, Math.max(0, bottom - minY));
  if (!target) {
    return {
      x: minX + (right - minX - width) / 2,
      y: minY + (bottom - minY - fitHeight) / 2,
      width,
      height: fitHeight,
    };
  }
  const below = bottom - target.y - target.height - GAP;
  const above = target.y - minY - GAP;
  const left = target.x - minX - GAP;
  const rightSide = right - target.x - target.width - GAP;
  const centeredX = clamp(target.x + (target.width - width) / 2, minX, right - width);
  const centeredY = clamp(target.y + (target.height - fitHeight) / 2, minY, bottom - fitHeight);
  if (below >= fitHeight) return { x: centeredX, y: target.y + target.height + GAP, width, height: fitHeight };
  if (above >= fitHeight) return { x: centeredX, y: target.y - GAP - fitHeight, width, height: fitHeight };
  if (rightSide >= width) return { x: target.x + target.width + GAP, y: centeredY, width, height: fitHeight };
  if (left >= width) return { x: target.x - width - GAP, y: centeredY, width, height: fitHeight };
  // Màn thấp (nằm ngang / chữ phóng to): giữ trong khung, cho phép cuộn nội dung và thoát.
  const room = Math.max(above, below);
  const height = Math.min(fitHeight, Math.max(Math.min(120, fitHeight), room));
  return {
    x: centeredX,
    y: clamp(below >= above ? target.y + target.height + GAP : target.y - GAP - height, minY, bottom - height),
    width,
    height,
  };
}
