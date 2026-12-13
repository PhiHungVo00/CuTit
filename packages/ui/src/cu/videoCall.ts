import { useEffect, useRef, useState, type PointerEvent } from 'react';

/**
 * Màn gọi video toàn màn hình kiểu ứng dụng nhắn tin (chủ dự án duyệt 13/12/2026): dùng chung cho gọi video bạn bè và gọi video Cu Tít.
 * CSS đi kèm: `@vietlearning/ui/cu-vcall.css`.
 */

type Corner = 'tr' | 'tl' | 'bl' | 'br';
const NEXT: Record<Corner, Corner> = { tr: 'br', br: 'bl', bl: 'tl', tl: 'tr' };

/**
 * Ô hình của mình (nhỏ, ở góc): kéo thả rồi tự hút về góc gần nhất. Chạm nhẹ (không kéo) ⇒ chuyển sang góc kế tiếp,
 * để ai không kéo được vẫn dời được ô hình bằng một lần chạm.
 */
export function usePipCorner() {
  const [corner, setCorner] = useState<Corner>('tr');
  const [shift, setShift] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const end = () => {
    drag.current = null;
    setShift(null);
  };
  return {
    className: `pip${corner[1] === 'l' ? ' l' : ''}${corner[0] === 'b' ? ' b' : ''}`,
    style: shift ? { transform: `translate(${shift.x}px,${shift.y}px)` } : undefined,
    onPointerDown(e: PointerEvent<HTMLElement>) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, moved: false };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (!d) return;
      const x = e.clientX - d.x;
      const y = e.clientY - d.y;
      if (!d.moved && Math.hypot(x, y) < 8) return;
      d.moved = true;
      setShift({ x, y });
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (!d) return;
      if (!d.moved) {
        end();
        return setCorner((c) => NEXT[c]);
      }
      const r = e.currentTarget.getBoundingClientRect();
      const left = r.left + r.width / 2 < window.innerWidth / 2;
      const top = r.top + r.height / 2 < window.innerHeight / 2;
      end();
      setCorner(`${top ? 't' : 'b'}${left ? 'l' : 'r'}` as Corner);
    },
    onPointerCancel: end
  };
}

/** Đồng hồ cuộc gọi "m:ss", bắt đầu đếm từ lần đầu `running` thành true (chưa nối máy ⇒ chuỗi rỗng). */
export function useCallClock(running: boolean): string {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (running && start === null) setStart(Date.now());
  }, [running, start]);
  useEffect(() => {
    if (start === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [start]);
  if (start === null) return '';
  const s = Math.max(0, Math.floor((now - start) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Chạm vào hình (không trúng nút, ô nhập hay ô hình của mình) ⇒ ẩn/hiện lớp nút đè lên hình. */
export function useHideControls() {
  const [off, setOff] = useState(false);
  return {
    off,
    onClick(e: { target: EventTarget }) {
      if (!(e.target as Element).closest?.('button,a,input,textarea,form,[role=alert],.pip')) setOff((o) => !o);
    }
  };
}
