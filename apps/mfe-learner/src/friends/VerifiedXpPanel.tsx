import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { verifiedXpAccount } from '@vietlearning/api-client/verifiedXp';
import type { FriendQuest } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages(
  {
    title: 'Chăm chỉ', friends: 'Cùng bạn học', xp: 'XP đã xác minh', streak: 'Chuỗi đã xác minh',
    pair: 'So với', refresh: 'Cập nhật', withdrawn: 'Tạm dừng xếp hạng. Bạn vẫn có thể ngừng chia sẻ.',
    day: 'ngày', days: 'ngày', me: 'Bạn',
    scope: 'Từ khi là bạn và cùng bật, hai bạn thấy XP tuần và chuỗi đã xác minh của nhau. Máy chủ xác minh bài làm, chỉ lưu phiên và điểm tối đa 90 ngày. Tắt để xóa.',
    grading: 'Tuần từ thứ Hai (giờ Việt Nam). Tính bài học thường và kiểm tra vượt do máy chủ xác minh trực tuyến, không phải tổng XP.',
    practice: 'Tối đa 90 ngày liên tiếp có XP đã xác minh, không tính ngày đóng băng.',
    on: 'Tham gia cùng bạn bè', off: 'Ngừng chia sẻ', retry: 'Thử lại',
    error: 'Chưa xác nhận được trạng thái chia sẻ. Hãy thử lại.',
    offline: 'Cần có mạng để xem hoặc đổi trạng thái chia sẻ.',
    alone: 'Chưa có kết quả chung để so sánh.', busy: 'Đang cập nhật…'
  },
  {
    title: 'Study habits', friends: 'Study buddies', xp: 'Verified XP', streak: 'Verified streak',
    pair: 'Compare with', refresh: 'Refresh', withdrawn: 'Rankings paused. You can still stop sharing.',
    day: 'day', days: 'days', me: 'You',
    scope: 'Once both friends opt in, you see each other’s verified weekly XP and streak. The server verifies your work and keeps only sessions and scores for up to 90 days. Stop sharing to erase them.',
    grading: 'Week starts Monday, Vietnam time. Online server-verified regular lessons and unit tests only. Not your total XP.',
    practice: 'Up to 90 consecutive days earning verified XP. Streak freezes do not count.',
    on: 'Join friends', off: 'Stop sharing', retry: 'Try again',
    error: 'Could not confirm sharing status. Please try again.',
    offline: 'Reconnect to see or change your sharing status.',
    alone: 'No shared results available.', busy: 'Updating…'
  }
);

type Member = { name: string; verifiedLessonXp: number; verifiedLessonDays: number };

// Chỉ hiện một cặp trên màn hình. null: không được xem.
export type DiligenceView =
  | null
  | { state: 'off' }
  | { state: 'alone' | 'withdraw' | 'retry' }
  | { state: 'pair'; self: Member; peer: Member };

interface PanelSource {
  read(signal: AbortSignal): Promise<DiligenceView>;
  choose(optIn: boolean, signal: AbortSignal): Promise<void>;
}

type Friend = Pick<FriendQuest, 'id' | 'displayName'>;

function sourceFor(friend: Friend | undefined, name: string, enabled: boolean): PanelSource {
  let account: ReturnType<typeof verifiedXpAccount> | undefined;
  const owner = () => account ??= verifiedXpAccount();
  let revision: string | null = null;
  return {
    async read(signal) {
      const client = await owner();
      if (!client || signal.aborted) return null;
      const state = await client.state(signal);
      if (!state || signal.aborted) return null;
      revision = state.revision;
      if (state.mode === 'off') return enabled ? { state: 'off' } : null;
      if (!enabled || state.mode === 'withdraw') return { state: 'withdraw' };
      // Lỗi tải bảng không được che nút rút quyền hoặc giữ bảng điểm cũ.
      const pair = friend && await client.compare(friend.id, signal).catch(() => undefined);
      if (signal.aborted) return null;
      if (friend && pair === undefined) return { state: 'retry' };
      if (!friend || !pair) return { state: 'alone' };
      return {
        state: 'pair',
        self: { name, verifiedLessonXp: pair.self.xp, verifiedLessonDays: pair.self.days },
        peer: { name: friend.displayName, verifiedLessonXp: pair.peer.xp, verifiedLessonDays: pair.peer.days }
      };
    },
    async choose(share, signal) {
      const client = await owner();
      if (client && !signal.aborted) await client.choose(share, revision, signal);
    }
  };
}

export default function ConnectedVerifiedXp({ friends, enabled, name }: { friends: Friend[]; enabled: boolean; name: string }) {
  const t = useT();
  const [selected, setSelected] = useState('');
  const friend = friends.find(f => f.id === selected) ?? friends[0];
  const source = useMemo(() => sourceFor(friend, name, enabled), [friend, name, enabled]);
  const selector = friends.length > 1 && (
    <label>{t('pair')}
      <select className="quiet block" style={{ maxWidth: '100%', minHeight: 44 }} value={friend.id} onChange={e => setSelected(e.target.value)}>
        {friends.map(f => <option value={f.id} key={f.id}>{f.displayName}</option>)}
      </select>
    </label>
  );
  return <Panel key={friend?.id ?? 'none'} source={source} selector={selector} />;
}

export function VerifiedXpPanel({ source, session }: { source?: PanelSource; session?: string }) {
  return source && session ? <Panel key={session} source={source} /> : null;
}

function Panel({ source, selector }: { source: PanelSource; selector?: ReactNode }) {
  const t = useT();
  const [streak, setStreak] = useState(false);
  const [board, setBoard] = useState<NonNullable<DiligenceView> | 'busy' | 'error' | 'offline' | 'hidden'>('hidden');
  const request = useRef<AbortController | null>(null);
  const update = async (choice?: boolean) => {
    request.current?.abort();
    if (document.hidden) return setBoard('hidden');
    if (!navigator.onLine) return setBoard('offline');
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBoard(previous => previous === 'hidden' ? 'hidden' : 'busy');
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
  useEffect(() => {
    if (typeof board === 'string' || board.state === 'off' || board.state === 'withdraw') return;
    const timer = window.setTimeout(() => void update(), 15_000);
    return () => window.clearTimeout(timer);
  }, [board]);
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
    <p className="note">{t('practice')}</p>
    <button className="cta block" type="button" onClick={() => void update(true)}>{t('on')}</button>
  </>);

  const leave = <button className="quiet block" type="button" onClick={() => void update(false)}>{t('off')}</button>;
  if (board.state === 'withdraw') return shell(<><p>{t('withdrawn')}</p>{leave}</>);
  const controls = <><button className="quiet block" type="button" onClick={() => void update()}>{t('refresh')}</button>{leave}</>;
  if (board.state === 'retry') return shell(<>{selector}<p role="status">{t('withdrawn')}</p>{controls}</>);
  if (board.state === 'alone') return shell(<>{selector}<p className="note">{t('alone')}</p>{controls}</>);
  if (board.state !== 'pair') return null;

  const metric = streak ? 'verifiedLessonDays' : 'verifiedLessonXp';
  const rows = [board.self, board.peer].sort((a, b) => b[metric] - a[metric]);
  return shell(<>
    {selector}
    <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
      <button type="button" style={{ fontSize: 14, minHeight: 44, padding: 6 }} className={streak ? 'quiet' : 'cta'} aria-pressed={!streak} onClick={() => setStreak(false)}>{t('xp')}</button>
      <button type="button" style={{ fontSize: 14, minHeight: 44, padding: 6 }} className={streak ? 'cta' : 'quiet'} aria-pressed={streak} onClick={() => setStreak(true)}>{t('streak')}</button>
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
    {controls}
  </>);
}
