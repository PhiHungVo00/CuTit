import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { defineMessages } from '@vietlearning/state';
import { CuTit } from '@vietlearning/ui';

const { useT } = defineMessages(
  {
    intro: 'Cu Tít ở đây! Chạm vào mình để hỏi bất cứ lúc nào.',
    reminder: 'Mỗi ngày một chặng ngắn. Chọn chặng nổi bật trên bản đồ nhé!',
    ask: 'Hỏi Bé Cu Tít',
    ok: 'Đã hiểu'
  },
  {
    intro: 'Cu Tít is here! Tap me to ask anything, any time.',
    reminder: 'One short stop a day. Pick the highlighted stop on the map!',
    ask: 'Ask Bé Cu Tít',
    ok: 'Got it'
  }
);

export default function BubbleIntro({ reminder, onClose }: { reminder: boolean; onClose: () => void }) {
  const t = useT();
  const bubbleRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    const main = document.querySelector<HTMLElement>('.shell-main');
    if (!bubble || !main) return;

    let reserved = 0;
    const reserveSpace = () => {
      const viewport = main.getBoundingClientRect();
      const callout = bubble.getBoundingClientRect();
      const sharesColumn = callout.left < viewport.right && callout.right > viewport.left;
      const next = sharesColumn ? Math.max(0, Math.ceil(viewport.bottom + reserved - callout.top) + 8) : 0;
      if (next !== reserved) {
        reserved = next;
        main.style.setProperty('--bubble-space', `${reserved}px`);
      }
    };
    reserveSpace();
    const observer = new ResizeObserver(reserveSpace);
    observer.observe(bubble);
    observer.observe(main);
    return () => {
      observer.disconnect();
      main.style.removeProperty('--bubble-space');
    };
  }, []);

  return (
    <div ref={bubbleRef} className="bubble-intro" role={reminder ? undefined : 'dialog'} aria-label={reminder ? undefined : t('intro')}>
      <p role={reminder ? 'status' : undefined}>{t(reminder ? 'reminder' : 'intro')}</p>
      <button type="button" onClick={onClose}>{t('ok')}</button>
      <Link className="cutit-bubble" to="/hoi-thoai" aria-label={t('ask')}>
        <CuTit mood="chan-dung" size={44} animate={false} alt="" />
      </Link>
    </div>
  );
}
