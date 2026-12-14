import { useEffect, useRef, useState, type ReactNode } from 'react';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages(
  {
    title: 'Chăm chỉ', friends: 'Cùng bạn học', xp: 'XP tuần này', streak: 'Chuỗi ngày học',
    day: 'ngày', days: 'ngày', me: 'Bạn',
    scope: 'Chỉ bạn bè cùng bật mới thấy tên, XP tuần và chuỗi ngày học của nhau. Bạn có thể tắt bất cứ lúc nào.',
    grading: 'Chỉ tính bài do máy chủ chấm. Tuần mới bắt đầu lúc 0 giờ thứ Hai, giờ Việt Nam.',
    practice: 'Chỉ tính các ngày liên tiếp có bài được máy chủ xác minh.',
    on: 'Tham gia cùng bạn bè', off: 'Ngừng chia sẻ', retry: 'Thử lại',
    error: 'Chưa xác nhận được trạng thái chia sẻ. Hãy thử lại.',
    offline: 'Cần có mạng để xem hoặc đổi trạng thái chia sẻ.',
    alone: 'Chưa có bạn cùng tham gia.', busy: 'Đang cập nhật…'
  },
  {
    title: 'Study habits', friends: 'Study buddies', xp: 'Weekly XP', streak: 'Study streak',
    day: 'day', days: 'days', me: 'You',
    scope: 'Only friends who also opt in see your name, weekly XP and study streak. Leave at any time.',
    grading: 'Only server-graded lessons count. Weeks start at midnight on Monday, Vietnam time.',
    practice: 'Only consecutive days with a verified lesson count.',
    on: 'Join friends', off: 'Stop sharing', retry: 'Try again',
    error: 'Could not confirm sharing status. Please try again.',
    offline: 'Reconnect to see or change your sharing status.',
    alone: 'No friends have joined yet.', busy: 'Updating…'
  }
);

type Member = { name: string; verifiedLessonXp: number; verifiedLessonDays: number };

// Mô hình hiển thị của một cặp, không phải hợp đồng mạng. null: không được xem.
export type DiligenceView =
  | null
  | { state: 'off' }
  | { state: 'alone' }
  | { state: 'pair'; self: Member; peer: Member };

interface PanelSource {
  read(signal: AbortSignal): Promise<DiligenceView>;
  choose(optIn: boolean, signal: AbortSignal): Promise<void>;
}

/** Chưa gắn vào màn Bạn bè. Cần nguồn đã kiểm quyền và khóa phiên riêng cho từng tài khoản/cặp. */
export function DiligencePanel({ source, session }: { source?: PanelSource; session?: string }) {
  return source && session ? <Panel key={session} source={source} /> : null;
}

function Panel({ source }: { source: PanelSource }) {
  const t = useT();
  const [streak, setStreak] = useState(false);
  const [board, setBoard] = useState<NonNullable<DiligenceView> | 'busy' | 'error' | 'offline' | 'hidden'>('busy');
  const request = useRef<AbortController | null>(null);
  const update = async (choice?: boolean) => {
    request.current?.abort();
    if (document.hidden) return setBoard('hidden');
    if (!navigator.onLine) return setBoard('offline');
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBoard('busy');
    try {
      if (choice !== undefined) await source.choose(choice, signal);
      if (signal.aborted) return;
      const state = await source.read(signal);
      if (!signal.aborted) setBoard(state ?? 'hidden');
    } catch {
      if (!signal.aborted) setBoard('error');
    }
  };
  useEffect(() => {
    const close = () => {
      request.current?.abort();
      setBoard(navigator.onLine ? 'hidden' : 'offline');
    };
    const refresh = () => { if (document.hidden) close(); else void update(); };
    refresh();
    window.addEventListener('offline', close);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      request.current?.abort();
      window.removeEventListener('offline', close);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [source]);
  if (board === 'hidden') return null;
  const shell = (body: ReactNode) => (
    <section className="card stack friend-list" aria-label={t('title')}>
      <header><p className="eyebrow">{t('friends')}</p><h2>{t('title')}</h2></header>
      {body}
    </section>
  );
  if (typeof board === 'string') return shell(<>
    <p role="status">{t(board)}</p>
    {board === 'error' && <button className="quiet block" type="button" onClick={() => void update()}>{t('retry')}</button>}
  </>);
  if (board.state === 'off') return shell(<>
    <p>{t('scope')}</p>
    <p className="note">{t('grading')}</p>
    <button className="cta block" type="button" onClick={() => void update(true)}>{t('on')}</button>
  </>);

  const leave = <button className="quiet block" type="button" onClick={() => void update(false)}>{t('off')}</button>;
  if (board.state === 'alone') return shell(<><p className="note">{t('alone')}</p>{leave}</>);
  if (board.state !== 'pair') return null;

  const metric = streak ? 'verifiedLessonDays' : 'verifiedLessonXp';
  const rows = [board.self, board.peer].sort((a, b) => b[metric] - a[metric]);
  return shell(<>
    <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
      <button type="button" style={{ fontSize: 14, padding: 6 }} className={streak ? 'quiet' : 'cta'} aria-pressed={!streak} onClick={() => setStreak(false)}>{t('xp')}</button>
      <button type="button" style={{ fontSize: 14, padding: 6 }} className={streak ? 'cta' : 'quiet'} aria-pressed={streak} onClick={() => setStreak(true)}>{t('streak')}</button>
    </div>
    <p className="note">{t(streak ? 'practice' : 'grading')}</p>
    <div className="rows" role="list">
      {rows.map(row => {
        const me = row === board.self;
        const value = row[metric];
        const unit = streak ? t(value === 1 ? 'day' : 'days') : 'XP';
        return (
          <div key={me ? 'self' : 'peer'} className="row" role="listitem">
            <strong>#{value === rows[0][metric] ? 1 : 2}</strong>
            <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{row.name}{me ? ' (' + t('me') + ')' : ''}</span>
            <strong>{value} {unit}</strong>
          </div>
        );
      })}
    </div>
    {leave}
  </>);
}
