import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ChatMessage } from './useChatSession';

const NEAR_TAIL = 48;

/** Chat Cu Tít có log cuộn riêng; nhập vai cuộn cùng nội dung của màn. */
function region(anchor: HTMLElement, logOnly: boolean): HTMLElement | null {
  const doc = anchor.ownerDocument;
  if (logOnly) return anchor.parentElement;
  for (let parent = anchor.parentElement; parent && parent !== doc.body; parent = parent.parentElement) {
    const overflow = doc.defaultView?.getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return parent;
  }
  return doc.scrollingElement as HTMLElement | null;
}

function tailDistance(anchor: HTMLElement, viewport: HTMLElement, logOnly: boolean): number {
  if (logOnly) return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
  const doc = anchor.ownerDocument;
  const bottom = viewport === doc.scrollingElement
    ? doc.documentElement.clientHeight
    : viewport.getBoundingClientRect().top + viewport.clientTop + viewport.clientHeight;
  const composer = doc.activeElement?.closest('form');
  const focusBottom = composer && anchor.parentElement?.parentElement?.contains(composer)
    ? composer.getBoundingClientRect().bottom
    : 0;
  return Math.max(anchor.getBoundingClientRect().bottom, focusBottom) - bottom;
}

/** Theo đuôi khi ở cuối, mở cuộc cũ hoặc tự gửi. Đọc tin phía trên thì giữ nguyên khung. */
export function useFollowReply(messages: readonly ChatMessage[], logOnly = false) {
  const tail = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const anchor = tail.current;
    if (!anchor) return;
    const doc = anchor.ownerDocument;
    const onScroll = (event: Event) => {
      const viewport = region(anchor, logOnly);
      if (!viewport || !(event.target === viewport || (event.target === doc && viewport === doc.scrollingElement))) return;
      following.current = tailDistance(anchor, viewport, logOnly) <= NEAR_TAIL;
    };
    doc.addEventListener('scroll', onScroll, true);
    return () => doc.removeEventListener('scroll', onScroll, true);
  }, [logOnly]);

  const follow = useCallback(() => {
    const anchor = tail.current;
    if (!anchor || !following.current) return;
    const viewport = region(anchor, logOnly);
    if (!viewport) return;
    const distance = tailDistance(anchor, viewport, logOnly);
    // Token tới liên tục: không khởi động lại hoạt ảnh cuộn ở mỗi token.
    if (distance > 0) viewport.scrollTop += distance;
  }, [logOnly]);

  useLayoutEffect(() => {
    if (messages.length) follow();
  }, [messages, follow]);

  return { tail, follow, followOnSend: () => { following.current = true; } };
}
