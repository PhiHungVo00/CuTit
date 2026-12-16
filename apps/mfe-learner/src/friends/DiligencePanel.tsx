import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { diligenceAccount } from '@vietlearning/api-client/diligence';
import type { FriendQuest } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';
import { CuTit } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { FriendAvatar } from './FriendAvatar';

const { useT } = defineMessages(
  {
    title: 'Chăm chỉ', friends: 'Cùng bạn học', xp: 'XP đã xác minh', streak: 'Chuỗi đã xác minh',
    pair: 'So với', refresh: 'Cập nhật', withdrawn: 'Tạm dừng xếp hạng. Bạn vẫn có thể ngừng chia sẻ.',
    day: 'ngày', days: 'ngày', me: 'Bạn',
    scope: 'Hai bạn thấy XP tuần và chuỗi của nhau từ khi đã kết bạn và cùng bật chia sẻ.',
    privacy: 'Chỉ lưu phiên và điểm tối đa 90 ngày. Ngừng chia sẻ để xóa.',
    grading: 'Chỉ XP từ “Xin chào!” và bài vượt do máy chủ chấm, không phải tổng XP. Tuần từ thứ Hai, giờ VN.',
    practice: 'Chuỗi tối đa 90 ngày liền có XP đã xác minh, không tính ngày đóng băng.',
    on: 'Tham gia cùng bạn bè', off: 'Ngừng chia sẻ', retry: 'Thử lại',
    error: 'Chưa xác nhận được trạng thái chia sẻ. Hãy thử lại.',
    offline: 'Cần có mạng để xem hoặc đổi trạng thái chia sẻ.',
    alone: 'Chưa có kết quả chung để so sánh.', busy: 'Đang cập nhật…'
  },
  {
    title: 'Study habits', friends: 'Study buddies', xp: 'Verified XP', streak: 'Verified streak',
    pair: 'Compare with', refresh: 'Refresh', withdrawn: 'Rankings paused. You can still stop sharing.',
    day: 'day', days: 'days', me: 'You',
    scope: 'You can see each other’s weekly XP and streak once you are friends and both opt in.',
    privacy: 'Sessions and scores are kept for up to 90 days. Stop sharing to erase them.',
    grading: 'Not your total XP. Only server-graded Hello! lessons and unit tests count. Weeks start Monday, Vietnam time.',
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
  let account: ReturnType<typeof diligenceAccount> | undefined;
  const owner = () => account ??= diligenceAccount();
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

export default function ConnectedDiligence({ friends, enabled, name }: { friends: Friend[]; enabled: boolean; name: string }) {
  const t = useT();
  const [selected, setSelected] = useState('');
  const friend = friends.find(f => f.id === selected) ?? friends[0];
  const source = useMemo(() => sourceFor(friend, name, enabled), [friend, name, enabled]);
  const selector = friends.length > 1 && (
    <label>{t('pair')}
      <select className="quiet block" style={{ maxWidth: '100%' }} value={friend.id} onChange={e => setSelected(e.target.value)}>
        {friends.map(f => <option value={f.id} key={f.id}>{f.displayName}</option>)}
      </select>
    </label>
  );
  return <Panel key={friend?.id ?? 'none'} source={source} selector={selector} friendshipId={friend?.id} />;
}

export function DiligencePanel({ source, session }: { source?: PanelSource; session?: string }) {
  return source && session ? <Panel key={session} source={source} /> : null;
}

function Panel({ source, selector, friendshipId }: { source: PanelSource; selector?: ReactNode; friendshipId?: string }) {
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
  useEffect(() => {
    if (typeof board === 'string' || board.state === 'off' || board.state === 'withdraw') return;
    const timer = window.setTimeout(() => void update(), 15_000);
    return () => window.clearTimeout(timer);
  }, [board]);
  if (board === 'hidden') return null;
  const shell = (body: ReactNode) => (
    <section className="card stack friend-list" aria-label={t('title')} style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
      <header style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 12px 4px 16px',
        borderRadius: 14, background: 'linear-gradient(105deg, var(--moss) 25%, var(--zone-friends))'
      }}>
        <div>
          <p className="eyebrow">{t('friends')}</p>
          <h2 style={{ fontSize: 26, lineHeight: 1.12, marginTop: 3 }}>{t('title')}</h2>
        </div>
        <CuTit mood="khen" size={78} animate={false} alt="" />
      </header>
      {body}
    </section>
  );
  if (typeof board === 'string') return shell(<>
    <p role="status">{t(board)}</p>
    {board === 'error' && <button className="quiet block" type="button" onClick={() => void update()}>{t('retry')}</button>}
  </>);
  const note = (icon: string, text: string) => (
    <div className="note" style={{ display: 'grid', gridTemplateColumns: '22px minmax(0,1fr)', gap: 8, lineHeight: 1.45 }}>
      <span aria-hidden="true"><CuIcon id={icon} /></span><p>{text}</p>
    </div>
  );
  if (board.state === 'off') return shell(<>
    <p style={{ fontSize: 15, lineHeight: 1.45, fontWeight: 500 }}>{t('scope')}</p>
    {note('sparkle', t('grading'))}
    {note('sun', t('practice'))}
    {note('lock', t('privacy'))}
    <button type="button" className="cta block" onClick={() => void update(true)}>{t('on')}</button>
  </>);

  const leave = <button type="button" className="quiet" style={{ borderColor: 'transparent', color: 'var(--muted)' }} onClick={() => void update(false)}>{t('off')}</button>;
  if (board.state === 'withdraw') return shell(<><p>{t('withdrawn')}</p>{leave}</>);
  const controls = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
      <button type="button" className="quiet" style={{ color: 'var(--green)' }} onClick={() => void update()}>{t('refresh')}</button>
      {leave}
    </div>
  );
  if (board.state === 'retry') return shell(<>{selector}<p role="status">{t('withdrawn')}</p>{controls}</>);
  if (board.state === 'alone') return shell(<>{selector}<p className="note">{t('alone')}</p>{controls}</>);
  if (board.state !== 'pair') return null;

  const metric = streak ? 'verifiedLessonDays' : 'verifiedLessonXp';
  const rows = [board.self, board.peer].sort((a, b) => b[metric] - a[metric]);
  const best = rows[0][metric];
  return shell(<>
    {selector}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 4, padding: 4, borderRadius: 16, background: 'var(--paper)' }}>
      {(['xp', 'streak'] as const).map(mode => {
        const selected = (mode === 'streak') === streak;
        return (
          <button type="button" key={mode} style={{
            fontSize: 14, padding: '6px 4px', boxShadow: 'none', border: 'none', borderRadius: 12,
            ...(!selected && { background: 'transparent', color: 'var(--green)' })
          }} className={selected ? 'cta' : 'quiet'} aria-pressed={selected}
            onClick={() => setStreak(mode === 'streak')}>{t(mode)}</button>
        );
      })}
    </div>
    <div className="stack" role="list">
      {rows.map(row => {
        const me = row === board.self;
        const value = row[metric];
        const first = value === best;
        const unit = streak ? t(value === 1 ? 'day' : 'days') : 'XP';
        return (
          <div key={me ? 'self' : 'peer'} role="listitem" style={{
            display: 'grid', gridTemplateColumns: '28px 36px minmax(0,1fr) auto', gap: '4px 9px', alignItems: 'center', padding: '5px 2px'
          }}>
            <strong style={{
              display: 'grid', placeItems: 'center', gridRow: 'span 2', height: 28, borderRadius: '50%',
              font: '800 16px var(--display)', background: first && value > 0 ? 'var(--gold)' : 'var(--moss)'
            }}>#{first ? 1 : 2}</strong>
            <FriendAvatar kind="diligence" id={friendshipId} side={me ? 'self' : 'peer'} name={row.name} size="rank" />
            <span style={{ fontWeight: 650, overflowWrap: 'anywhere' }}>{row.name}{me && <span className="note"> ({t('me')})</span>}</span>
            <strong style={{ font: '800 19px/1.2 var(--display)', color: 'var(--green)' }}>{value} {unit}</strong>
            <span aria-hidden="true" style={{ gridColumn: '3 / -1', background: 'var(--moss)', height: 7, borderRadius: 6 }}>
              <span style={{ display: 'block', background: 'var(--btn)', width: (best ? value / best * 100 : 0) + '%', height: '100%', borderRadius: 6 }} />
            </span>
          </div>
        );
      })}
    </div>
    {note(streak ? 'sun' : 'sparkle', t(streak ? 'practice' : 'grading'))}
    {controls}
  </>);
}
