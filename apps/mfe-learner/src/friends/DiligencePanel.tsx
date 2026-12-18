import { useEffect, useMemo, useRef, useState } from 'react';
import { diligenceAccount } from '@vietlearning/api-client/diligence';
import type { PairState, ShareChoice } from '@vietlearning/contracts/api/diligence';
import type { FriendQuest } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';
import { FriendAvatar } from './FriendAvatar';

const { useT } = defineMessages({
  title: 'Chuỗi cùng bạn', select: 'Bạn học', incoming: '{n} lời mời mới', oneInvite: '1 lời mời mới',
  invite: 'Mời cùng giữ chuỗi', accept: 'Đồng ý', cancel: 'Bỏ qua', cancelInvite: 'Hủy lời mời',
  outgoing: 'Đã mời. Chờ bạn đồng ý.', request: 'Mời bạn giữ chuỗi', empty: 'Chưa có chuỗi chung.',
  rules: 'Cả hai hoàn tất một bài thường trực tuyến cùng ngày để thêm một ngày chuỗi (giờ Việt Nam).',
  details: 'Cách tính và quyền riêng tư',
  scope: 'Chỉ hai bạn thấy trạng thái hôm nay sau khi cùng đồng ý. Tối đa 5 chuỗi cùng lúc. Bài ngoại tuyến vẫn tính XP cá nhân, không cộng chuỗi chung.',
  pause: 'Tạm dừng hiển thị', loading: 'Đang kiểm tra…', retry: 'Thử lại', offline: 'Mất mạng. Kết nối lại để xem hoặc dừng chuỗi.',
  error: 'Không đọc được trạng thái mới.', limit: 'Một trong hai đã đủ 5 chuỗi hoặc có lời mời đang chờ.',
  count: '{n} ngày cùng học', oneDay: '1 ngày cùng học',
  both: 'Cả hai đã học', mine: 'Bạn đã học', peer: 'Bạn ấy đã học', neither: 'Chưa ai xác nhận', today: 'Hôm nay: {status}',
  options: 'Tùy chọn chuỗi với {name}', endAsk: 'Dừng sẽ xóa lịch sử chuỗi của cả hai.', endConfirm: 'Dừng và xóa chuỗi', keep: 'Giữ chuỗi',
  more: 'Xem thêm lời mời', firstInvites: 'Về lời mời đầu'
}, {
  title: 'Friend Streak', select: 'Study buddy', incoming: '{n} new invites', oneInvite: '1 new invite',
  invite: 'Invite to a streak', accept: 'Accept', cancel: 'Decline', cancelInvite: 'Cancel invite',
  outgoing: 'Invite sent. Waiting for your friend.', request: 'Invited you to a streak', empty: 'No shared streaks yet.',
  rules: 'Both finish a regular online lesson on the same day to add one streak day (Vietnam time).',
  details: 'How it works and privacy',
  scope: 'Only the two friends see today’s status once both agree. Up to five streaks. Offline lessons still earn personal XP, not shared days.',
  pause: 'Sharing paused', loading: 'Checking…', retry: 'Try again', offline: 'You’re offline. Reconnect to view or end a streak.',
  error: 'Could not read the current status.', limit: 'One of you has five active streaks or pending invites.',
  count: '{n} shared days', oneDay: '1 shared day', both: 'Both studied', mine: 'You studied', peer: 'Friend studied', neither: 'Neither verified',
  today: 'Today: {status}', options: 'Streak options with {name}',
  endAsk: 'Ending the streak erases its history for both friends.', endConfirm: 'End and erase streak', keep: 'Keep streak',
  more: 'More invites', firstInvites: 'Back to first invites'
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

type Roster = Awaited<ReturnType<NonNullable<Awaited<ReturnType<typeof diligenceAccount>>>['ready']>>;
const PAGE = 5;

export default function ConnectedDiligence({ friends, enabled }: { friends: Friend[]; enabled: boolean }) {
  const t = useT();
  const [choice, choose] = useState('');
  const [offset, page] = useState(0);
  const [roster, put] = useState<Roster | 'loading' | 'offline' | 'hidden' | 'error'>('loading');
  const heading = useRef<HTMLHeadingElement>(null);
  const retry = useRef<() => void>(() => undefined);
  useEffect(() => {
    let controller: AbortController | undefined;
    let stopped = false, changed = false;
    let unsubscribe: (() => void) | undefined;
    const refresh = async () => {
      controller?.abort();
      if (stopped || changed || document.hidden) { put('hidden'); return; }
      if (!navigator.onLine) { put('offline'); return; }
      const signal = (controller = new AbortController()).signal;
      try {
        const api = await diligenceAccount();
        const next = !signal.aborted && api ? await api.ready(signal, true) : 'hidden';
        if (!signal.aborted) put(next);
      } catch { if (!signal.aborted) put('error'); }
    };
    retry.current = () => { void refresh(); };
    void import('@vietlearning/api-client/session').then(m => {
      if (!stopped) unsubscribe = m.getAuthSession().onUserChange(() => {
        changed = true;
        controller?.abort();
        choose('');
        page(0);
        put('hidden');
      });
    }, () => undefined);
    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    for (const event of ['online', 'offline']) window.addEventListener(event, refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      controller?.abort();
      unsubscribe?.();
      window.clearInterval(timer);
      for (const event of ['online', 'offline']) window.removeEventListener(event, refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
  if (!friends.length || roster === 'hidden') return null;
  const pending = typeof roster === 'string';
  const byId = new Map(friends.map(f => [f.id, f]));
  const incoming = !pending && enabled ? roster.incomingIds.filter(id => byId.has(id)) : [];
  const start = offset < incoming.length ? offset : 0;
  const pairs = pending ? [] : roster.pairIds ?? [];
  const tracked = new Set([...pairs, ...incoming]);
  const selected = !pending ? byId.get(choice) ?? (friends.length === 1 || !roster.pairIds ? friends[0] : undefined) : undefined;
  const wanted = new Set([...pairs, ...incoming.slice(start, start + PAGE)]);
  if (selected) wanted.add(selected.id);
  const shown = [...wanted].flatMap(id => byId.get(id) ?? []);
  const available = friends.filter(f => !tracked.has(f.id));
  const updated = (id: string, state: PairState) => {
    heading.current?.focus();
    retry.current(); // hủy lượt GET bắt đầu trước khi đổi quyền
    const keep = state && state.mode !== 'empty';
    put(prev => typeof prev === 'string' ? prev : {
      ...prev, incomingIds: prev.incomingIds.filter(i => i !== id),
      pairIds: prev.pairIds && [...prev.pairIds.filter(i => i !== id), ...(keep ? [id] : [])]
    });
    if (choice === id && keep) choose('');
  };
  return <section className="card stack" aria-label={t('title')}>
    <h2 className="m-0" tabIndex={-1} ref={heading}>{t('title')}</h2>
    {enabled && <p className="caption">{t('rules')}</p>}
    {pending ? <p role="status">{t(roster)}</p> : <>
      {incoming.length > 0 && <p className="caption">{incoming.length === 1 ? t('oneInvite') : t('incoming', { n: incoming.length })}</p>}
      {!tracked.size && enabled && <p className="caption">{t('empty')}</p>}
      {shown.length > 0 && <ul className="m-0 list-none p-0" role="list">{shown.map(friend => (
        <ConnectedRow key={friend.id} friend={friend} enabled={enabled} offer={selected?.id === friend.id}
          onChoice={state => updated(friend.id, state)} />
      ))}</ul>}
      {incoming.length > PAGE && <button type="button" className="quiet"
        onClick={() => page(start + PAGE < incoming.length ? start + PAGE : 0)}>
        {t(start + PAGE < incoming.length ? 'more' : 'firstInvites')}</button>}
      {(enabled ? available.length > 0 : !roster.pairIds) && friends.length > 1 && (
        <label className="caption">{t('select')}
          <select className="quiet mt-1 block min-h-11 w-full" value={selected?.id ?? ''} onChange={e => choose(e.target.value)}>
            <option value="">{t('select')}</option>
            {(enabled ? available : friends).map(f => <option key={f.id} value={f.id}>{f.displayName}</option>)}
          </select>
        </label>
      )}
    </>}
    {roster === 'error' && <button className="quiet" type="button" onClick={() => retry.current()}>{t('retry')}</button>}
    {enabled && <details className="caption"><summary className="min-h-11 cursor-pointer py-2">{t('details')}</summary><p>{t('scope')}</p></details>}
  </section>;
}

function ConnectedRow({ friend, enabled, offer, onChoice }: { friend: Friend; enabled: boolean; offer: boolean; onChoice: (next: PairState) => void }) {
  const source = useMemo(() => pairSource(friend, enabled), [friend.id, enabled]);
  return <DiligenceRow friend={friend} source={source} offer={offer} onChoice={onChoice} />;
}

export function DiligenceRow({ source, friend, offer = true, onChoice }: {
  source: Source; friend: Friend; offer?: boolean; onChoice?: (next: PairState) => void;
}) {
  const t = useT();
  const [view, setView] = useState<View | 'loading' | 'hidden' | 'error' | 'offline'>('loading');
  const [end, setEnd] = useState(false);
  const menu = useRef<HTMLButtonElement>(null), keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (end) keep.current?.focus(); }, [end]);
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
      if (action) { setEnd(false); setLimit(false); onChoice?.(state); }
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
    const timer = window.setInterval(() => { if (latest.current?.mode !== 'incoming' && !document.hidden && navigator.onLine) void refresh(undefined, true); }, 15_000);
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
  if (view === 'hidden' || view === 'offline' || (!offer && typeof view !== 'string' && view.mode === 'empty')) return null;
  const action = (label: Parameters<typeof t>[0], command: Action, primary = false) =>
    <button className={primary ? 'cta min-h-12' : 'quiet min-h-11'} type="button" onClick={() => void refresh(command)}>{t(label)}</button>;
  const back = () => { setEnd(false); menu.current?.focus(); };
  const mayEnd = view === 'error' ? latest.current && 'revision' in latest.current
    : typeof view !== 'string' && (view.mode === 'active' || view.mode === 'closed');
  const active = typeof view !== 'string' && view.mode === 'active' ? view : null;
  const name = friend.displayName;
  return <li className="py-2" style={{ borderBlockStart: '1px solid var(--line)' }}
    onKeyDown={e => { if (end && e.key === 'Escape') { e.stopPropagation(); back(); } }}>
    {limit && <p role="alert">{t('limit')}</p>}
    <div className="flex min-w-0 items-center gap-2">
      {active && <span className="shrink-0"><FriendAvatar kind="diligence" side="peer" id={friend.id} name={name} size="rank" /></span>}
      <strong className="min-w-0 break-words" style={{ fontSize: 15 }}>{name}</strong>
      {active && <div style={{ marginInlineStart: 'auto', textAlign: 'end', flex: '0 1 auto', minWidth: 76, maxWidth: '44%', lineHeight: 1.3 }}>
        <b className="block" style={{ fontSize: 13 }} data-testid="paired-streak-days">{active.days === 1 ? t('oneDay') : t('count', { n: active.days })}</b>
        <span className="caption block">{t('today', { status: t(active.selfToday ? active.peerToday ? 'both' : 'mine' : active.peerToday ? 'peer' : 'neither') })}</span>
      </div>}
      {mayEnd && <button className="quiet min-h-11 min-w-11" style={{ width: 44, padding: 0 }} type="button" ref={menu} aria-expanded={end}
        aria-label={t('options', { name })} onClick={() => end ? back() : setEnd(true)}>⋯</button>}
    </div>
    {end && mayEnd && <div className="flex flex-wrap items-center gap-2 pt-2">
      <p className="m-0 w-full">{t('endAsk')}</p>
      <button className="quiet min-h-11" type="button" ref={keep} onClick={back}>{t('keep')}</button>{action('endConfirm', 'end')}
    </div>}
    {typeof view === 'string' ? <>
      <p role="status" className="caption">{t(view)}</p>
      {view === 'error' && <button type="button" className="quiet" onClick={() => void refresh()}>{t('retry')}</button>}
    </> : view.mode === 'closed' ? <p className="caption">{t('pause')}</p>
      : view.mode === 'outgoing' ? <div className="flex flex-wrap items-center gap-2 pt-2"><p className="caption m-0 w-full">{t('outgoing')}</p>{action('cancelInvite', 'end')}</div>
      : view.mode === 'incoming' ? <div className="flex flex-wrap items-center gap-2 pt-2"><p className="caption m-0 w-full">{t('request')}</p>
        {action('accept', 'accept', true)}{action('cancel', 'end')}</div>
      : view.mode === 'empty' ? action('invite', 'invite', true) : null}
  </li>;
}
