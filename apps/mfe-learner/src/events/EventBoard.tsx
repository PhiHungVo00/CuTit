import { useEffect, useRef, useState } from 'react';
import { request } from '@vietlearning/api-client';
import { EventProfileBoard as BoardSchema, type EventProfileBoardData as EventBoardData } from '@vietlearning/contracts/api/private-event-sharing';
import { LearnerEventsSchema } from '@vietlearning/contracts/api/private-event';
import { defineMessages } from '@vietlearning/state';
import { EventChibi } from './EventChibi';
import { EventStandings } from './EventStandings';
import { useEventSession, type EventSession } from './useEventSession';

const { useT } = defineMessages({ wait: 'Đang cập nhật…' }, { wait: 'Updating…' });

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
    <EventStandings rows={session ? rows : null} renderChibi={avatar => <EventChibi avatar={avatar} size={48} />} />
    {(!session || !rows) && <p className="note">{t('wait')}</p>}
  </div>;
}
