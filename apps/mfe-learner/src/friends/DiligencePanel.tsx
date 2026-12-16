import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { diligenceAccount } from '@vietlearning/api-client/diligence';
import type { PairState, ShareChoice } from '@vietlearning/contracts/api/diligence';
import type { FriendQuest } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';
import { CuTit } from '@vietlearning/ui';
import { FriendAvatar } from './FriendAvatar';

const { useT } = defineMessages({
  title: 'Chuỗi cùng bạn', kicker: 'Cùng học mỗi ngày', select: 'Bạn học', incoming: '{n} lời mời mới', oneInvite: '1 lời mời mới',
  invite: 'Mời cùng giữ chuỗi', accept: 'Đồng ý', cancel: 'Bỏ qua', cancelInvite: 'Hủy lời mời',
  outgoing: 'Đã mời. Chờ bạn đồng ý để bắt đầu.', request: 'Bạn này muốn cùng bạn giữ chuỗi.',
  rules: 'Cả hai hoàn tất một bài thường trong cùng ngày thì chuỗi dài thêm 1 ngày (giờ Việt Nam).',
  scope: 'Chỉ hiện trạng thái hôm nay giữa hai bạn sau khi cùng đồng ý. Tối đa 5 chuỗi cùng lúc.',
  online: 'Cần xác minh trực tuyến. Bài học ngoại tuyến vẫn lưu tiến độ và XP cá nhân nhưng không tự cộng chuỗi chung.',
  pause: 'Tạm dừng hiển thị. Bạn vẫn có thể dừng chuỗi chung.', loading: 'Đang kiểm tra…', retry: 'Cập nhật',
  offline: 'Mất mạng. Kết nối lại để xem chuỗi và thay đổi chia sẻ.', error: 'Không đọc được trạng thái mới. Hãy thử lại.',
  limit: 'Một trong hai đã đủ 5 chuỗi hoặc có lời mời đang chờ.', self: 'Bạn', done: 'Đã xác nhận hôm nay',
  todo: 'Chưa xác nhận hôm nay', count: '{n} ngày cùng học', oneDay: '1 ngày cùng học', today: 'Hôm nay · giờ Việt Nam',
  end: 'Dừng chuỗi chung', endAsk: 'Dừng sẽ xóa lịch sử chuỗi của cả hai.', endConfirm: 'Dừng và xóa chuỗi', keep: 'Giữ chuỗi',
}, {
  title: 'Friend Streak', kicker: 'Study together daily', select: 'Study buddy', incoming: '{n} new invites', oneInvite: '1 new invite',
  invite: 'Invite to a streak', accept: 'Accept', cancel: 'Decline', cancelInvite: 'Cancel invite',
  outgoing: 'Invite sent. Your friend needs to accept.', request: 'Your friend invited you to a shared streak.',
  rules: 'You both need to finish a regular lesson on the same day to add one day (Vietnam time).',
  scope: 'Only the two friends can see today’s status after both agree. Up to five shared streaks.',
  online: 'Requires online verification. Offline lessons still count for personal progress and XP, not the shared streak.',
  pause: 'Comparison paused. You can still end your shared streak.', loading: 'Checking…', retry: 'Refresh',
  offline: 'You’re offline. Reconnect to see or change your streak.', error: 'Could not read the current status. Try again.',
  limit: 'One of you has five active streaks or pending invites.', self: 'You', done: 'Verified today',
  todo: 'Not verified today', count: '{n} shared days', oneDay: '1 shared day', today: 'Today · Vietnam time',
  end: 'End shared streak', endAsk: 'Ending the streak erases its history for both friends.', endConfirm: 'End and erase streak', keep: 'Keep streak',
});

type Friend = Pick<FriendQuest, 'id' | 'displayName'>;
type Action = ShareChoice['action'];
type View = NonNullable<PairState>;
interface Source {
  read(signal: AbortSignal): Promise<PairState>;
  change(action: Action, revision: string | null, signal: AbortSignal): Promise<PairState>;
}
function pairSource(friend: Friend, enabled: boolean): Source {
  let auth: ReturnType<typeof diligenceAccount> | undefined;
  const account = () => auth ??= diligenceAccount();
  const visible = (state: PairState): PairState => {
    if (enabled || !state) return state;
    return state.mode === 'empty' ? null : { mode: 'closed', revision: state.revision };
  };
  return {
    async read(signal) {
      const api = await account();
      return api && !signal.aborted ? visible(await api.pair(friend.id, signal)) : null;
    },
    async change(action, revision, signal) {
      const api = await account();
      if (!api || signal.aborted || (!enabled && action !== 'end')) return null;
      return visible(await api.choose({ friendshipId: friend.id, action, revision }, signal));
    }
  };
}

export default function ConnectedDiligence({ friends, enabled, name }: { friends: Friend[]; enabled: boolean; name: string }) {
  const t = useT();
  const [selected, select] = useState('');
  const [invites, setInvites] = useState<string[]>([]);
  const consumedAt = useRef(new Map<string, number>());
  const friend = friends.find(f => f.id === selected) ?? friends.find(f => invites.includes(f.id)) ?? friends[0];
  useEffect(() => {
    if (!enabled) return;
    let controller: AbortController | undefined;
    let disposed = false, sessionChanged = false;
    let unsubscribe: (() => void) | undefined;
    const refresh = async () => {
      controller?.abort();
      if (disposed || sessionChanged || !navigator.onLine || document.hidden) { setInvites([]); return; }
      const startedAt = performance.now();
      const signal = (controller = new AbortController()).signal;
      try {
        const api = await diligenceAccount();
        const ids = !signal.aborted && api ? (await api.ready(signal)).incomingIds : [];
        if (!signal.aborted) {
          // Chặn riêng câu trả lời bắt đầu trước thao tác. Lời mời mới từ cùng bạn vẫn hiện ở lượt đọc mới.
          const consumed = consumedAt.current;
          setInvites(ids.filter(i => (consumed.get(i) ?? -1) < startedAt));
          for (const [id, when] of consumed) if (when < startedAt) consumed.delete(id);
        }
      } catch {
        if (!signal.aborted) setInvites([]);
      }
    };
    void import('@vietlearning/api-client/session').then(m => {
      if (!disposed) unsubscribe = m.getAuthSession().onUserChange(() => {
        sessionChanged = true;
        controller?.abort();
        consumedAt.current.clear();
        setInvites([]);
      });
    }, () => undefined);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    window.addEventListener('offline', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      controller?.abort();
      unsubscribe?.();
      window.clearInterval(timer);
      window.removeEventListener('offline', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
  const source = useMemo(() => friend && pairSource(friend, enabled), [friend?.id, enabled]);
  if (!friend || !source) return null;
  const selector = friends.length > 1 ? (
    <label>{t('select')}
      <select className="quiet block" style={{ maxWidth: '100%' }} value={friend.id} onChange={e => select(e.target.value)}>
        {friends.map(f => <option key={f.id} value={f.id}>{f.displayName}{invites.includes(f.id) ? ' •' : ''}</option>)}
      </select>
    </label>
  ) : undefined;
  const consumeInvite = () => {
    consumedAt.current.set(friend.id, performance.now());
    setInvites(ids => ids.filter(i => i !== friend.id));
  };
  return <DiligencePanel key={friend.id} source={source} friend={friend} name={name} onChoice={consumeInvite}
    selector={invites.length ? <><p className="note">{invites.length === 1 ? t('oneInvite') : t('incoming', { n: invites.length })}</p>{selector}</> : selector} />;
}

export function DiligencePanel({ source, friend, name, selector, onChoice }: { source: Source; friend: Friend; name: string; selector?: ReactNode; onChoice?: () => void }) {
  const t = useT();
  const [view, setView] = useState<View | 'loading' | 'hidden' | 'error' | 'offline'>('loading');
  const [end, setEnd] = useState(false);
  const changing = useRef(false);
  const [limit, setLimit] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const sealed = useRef(false);
  const latest = useRef<View | null>(null);
  const refresh = async (action?: Action, quiet?: boolean) => {
    if (sealed.current) return;
    if (changing.current) return;
    if (action) changing.current = true;
    activeRequest.current?.abort();
    if (document.hidden || !navigator.onLine) {
      if (action) changing.current = false;
      setView(navigator.onLine ? 'hidden' : 'offline');
      return;
    }
    const { signal } = (activeRequest.current = new AbortController());
    if (!quiet) setView('loading');
    try {
      const old = latest.current;
      const state = action ? await source.change(action, old && 'revision' in old ? old.revision : null, signal) : await source.read(signal);
      if (signal.aborted || sealed.current) return;
      latest.current = state;
      setView(state ?? 'hidden');
      if (action) { setEnd(false); setLimit(false); onChoice?.(); }
    } catch (err) {
      if (signal.aborted) return;
      if ((err as { code?: string })?.code === 'diligence_pair_limit') {
        setLimit(true);
        changing.current = false;
        void refresh();
      } else setView('error');
    } finally { if (action) changing.current = false; }
  };
  useEffect(() => {
    sealed.current = false;
    latest.current = null;
    let cleanup: (() => void) | undefined;
    let disposed = false;
    const refreshScreen = () => {
      setLimit(false); setEnd(false);
      if (document.hidden || !navigator.onLine) {
        activeRequest.current?.abort();
        setView(navigator.onLine ? 'hidden' : 'offline');
      } else void refresh();
    };
    void import('@vietlearning/api-client/session').then(m => {
      if (!disposed) cleanup = m.getAuthSession().onUserChange(() => {
        sealed.current = true;
        activeRequest.current?.abort();
        latest.current = null;
        setView('hidden');
      });
    }, () => undefined);
    refreshScreen();
    window.addEventListener('online', refreshScreen);
    window.addEventListener('offline', refreshScreen);
    document.addEventListener('visibilitychange', refreshScreen);
    const timer = window.setInterval(() => { if (!document.hidden && navigator.onLine) void refresh(undefined, true); }, 15_000);
    return () => {
      disposed = true; sealed.current = true;
      activeRequest.current?.abort();
      cleanup?.();
      window.clearInterval(timer);
      window.removeEventListener('online', refreshScreen);
      window.removeEventListener('offline', refreshScreen);
      document.removeEventListener('visibilitychange', refreshScreen);
    };
  }, [source]);
  if (view === 'hidden' && !selector) return null;

  const action = (label: Parameters<typeof t>[0], command: Action, primary = false) =>
    <button className={primary ? 'cta block' : 'quiet'} type="button" onClick={() => void refresh(command)}>{t(label)}</button>;
  const tools = <button className="quiet" type="button" onClick={() => void refresh()}>{t('retry')}</button>;
  const stop = end ? (
    <div className="stack"><p>{t('endAsk')}</p>{action('endConfirm', 'end')}
      <button className="quiet" type="button" onClick={() => setEnd(false)}>{t('keep')}</button></div>
  ) : <button className="quiet" type="button" onClick={() => setEnd(true)}>{t('end')}</button>;
  const member = (side: 'self' | 'peer', label: string, done: boolean) =>
    <li className="profile-meta" key={side}>
      <FriendAvatar kind="diligence" side={side} id={friend.id} name={label} />
      <div><strong>{label}</strong><p className="caption">{t(done ? 'done' : 'todo')}</p></div>
    </li>;
  return (
    <section className="card stack friend-list" aria-label={t('title')} style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
      <header className="inset-head">
        <div><p className="eyebrow">{t('kicker')}</p><h2>{t('title')}</h2></div>
        <CuTit mood="khen" size={64} animate={false} alt="" />
      </header>
      {selector}
      {limit && <p role="alert">{t('limit')}</p>}
      {view === 'hidden' ? null : typeof view === 'string' ? (
        <><p role="status">{t(view)}</p>{view === 'error' && tools}{view === 'error' && latest.current && 'revision' in latest.current && stop}</>
      ) : view.mode === 'active' ? (
        <>
          <div className="note"><strong data-testid="paired-streak-days">{view.days === 1 ? t('oneDay') : t('count', { n: view.days })}</strong></div>
          <p className="eyebrow">{t('today')}</p>
          <ul className="m-0 grid list-none gap-2 p-0" aria-label={t('today')}>
            {member('self', name || t('self'), view.selfToday)}
            {member('peer', friend.displayName, view.peerToday)}
          </ul>
          <p>{t('rules')}</p><p className="note">{t('online')}</p>
          <div className="flex flex-wrap gap-2">{tools}{stop}</div>
        </>
      ) : view.mode === 'closed' ? <>{t('pause')}{stop}</>
        : view.mode === 'outgoing' ? <><p role="status">{t('outgoing')}</p>{tools}{action('cancelInvite', 'end')}</>
          : <>
            {view.mode === 'incoming' && <p>{t('request')}</p>}
            <p>{t('rules')}</p><p className="note">{t('scope')}</p>
            {view.mode === 'incoming' ? <>{action('accept', 'accept', true)}{action('cancel', 'end')}</>
              : action('invite', 'invite', true)}
          </>}
    </section>
  );
}
