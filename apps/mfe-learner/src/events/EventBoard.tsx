import { useEffect, useRef, useState } from 'react';
import { request } from '@vietlearning/api-client';
import { EventProfileBoard as BoardSchema, type EventProfileBoardData as EventBoardData } from '@vietlearning/contracts/api/private-event-sharing';
import { LearnerEventsSchema } from '@vietlearning/contracts/api/private-event';
import { defineMessages } from '@vietlearning/state';
import { EventChibi } from './EventChibi';
import { useEventSession, type EventSession } from './useEventSession';

const { useT } = defineMessages({
  heading: 'Bảng điểm', me: 'Bạn', player: 'Bạn chơi', rank: 'Hạng {n}', score: '{n} trên 5', wait: 'Đang cập nhật…'
}, {
  heading: 'Standings', me: 'You', player: 'Player', rank: 'Rank {n}', score: '{n} out of 5', wait: 'Updating…'
});

const root = '/v1/private-events';
type Rows = EventBoardData['standings'];

// Chỉ dùng V1 khi Gateway chưa có V3. Không gắn danh tính vào phản hồi cũ hoặc ghép danh sách theo bí danh.
async function fetchBoard(id: string, { getToken }: EventSession, signal: AbortSignal): Promise<EventBoardData | null> {
  try {
    return await request(root + '/' + id + '/board-v3', { getToken, signal, schema: BoardSchema });
  } catch (error) {
    if (signal.aborted || (error as { status?: number })?.status !== 404) throw error;
    const v1 = await request(root, { getToken, signal, schema: LearnerEventsSchema });
    const event = v1.events.find(e => e.id === id);
    if (event?.state !== 'finalized') return null;
    return { validForMs: 15_000, standings: event.standings.map(row => ({ ...row, identity: null })) };
  }
}

export default function EventBoard({ id }: { id: string }) {
  const t = useT();
  const session = useEventSession();
  const area = useRef<HTMLDivElement>(null);
  const [rows, set] = useState<Rows | null>(null);
  useEffect(() => {
    if (!session || !area.current) return;
    let refresh: number, expiry: number, controller: AbortController;
    const clear = () => {
      controller?.abort();
      window.clearTimeout(refresh);
      window.clearTimeout(expiry);
      set(null);
    };
    const read = async () => {
      if (session.signal.aborted || document.hidden || !navigator.onLine) return clear();
      controller?.abort();
      const { signal } = controller = new AbortController();
      const start = Date.now();
      // Tính từ lúc gửi, kể cả khi phản hồi tới chậm. Không nới hạn khi chờ lần đọc sau.
      refresh = window.setTimeout(read, 10_000);
      try {
        const value = await fetchBoard(id, session, signal);
        if (signal.aborted || session.signal.aborted) return;
        const elapsed = Date.now() - start;
        const left = (value?.validForMs ?? 0) - elapsed;
        if (!value || elapsed < 0 || left <= 0 || document.hidden || !navigator.onLine) return set(null);
        window.clearTimeout(expiry);
        expiry = window.setTimeout(() => set(null), left);
        set(value.standings);
      } catch {
        if (!signal.aborted) set(null);
      }
    };
    session.signal.addEventListener('abort', clear);
    // Không thăm dò các bảng ngoài khung nhìn khi một nhóm có nhiều sự kiện.
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (entries[entries.length - 1]?.isIntersecting) void read(); else clear();
    });
    if (observer) observer.observe(area.current); else void read();
    return () => {
      observer?.disconnect();
      session.signal.removeEventListener('abort', clear);
      clear();
    };
  }, [id, session]);
  return <div ref={area}>
    <h4 style={{ font: '800 19px/1.3 var(--display)', marginBottom: 6 }}>{t('heading')}</h4>
    {!session || !rows ? <p className="note">{t('wait')}</p> :
      <ol aria-label={t('heading')} style={{ margin: 0, padding: 0 }}>
        {rows.map(({ alias, rank, score, mine, identity }, i) => <li key={alias + ':' + i}
          aria-current={mine ? 'true' : undefined} style={{ display: 'grid', alignItems: 'center', gap: 6,
            gridTemplateColumns: 'auto 36px minmax(0,1fr) auto', borderBottom: '1px solid var(--line)',
            background: mine ? 'var(--moss)' : undefined, padding: '10px 6px', fontWeight: 700 }}>
          <span><span className="sr-only">{t('rank', { n: rank })}</span><span aria-hidden="true">{rank}</span></span>
          <EventChibi avatar={identity?.avatar} />
          <bdi style={{ overflowWrap: 'anywhere' }}>{identity ? identity.name + (mine ? ' · ' + t('me') : '')
            : mine ? t('me') : t('player') + ' ' + alias}</bdi>
          <strong><span className="sr-only">{t('score', { n: score })}</span><span aria-hidden="true">{score}/5</span></strong>
        </li>)}
      </ol>}
  </div>;
}
