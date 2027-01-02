import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { request } from '@vietlearning/api-client';
import {
  FriendInviteResponseSchema,
  FriendQuestSchema,
  FriendRemoveResponseSchema,
  FriendsResponseSchema,
  type FriendInvite,
  type FriendQuest,
  type FriendsResponse
} from '@vietlearning/contracts/api';
import { dayKey } from '@vietlearning/state';
import { AvatarCircle, EmptyState } from '@vietlearning/ui';
import { useT } from './i18n';

const DiligencePanel = lazy(() => import('./DiligencePanel'));
const VerifiedXpPanel = lazy(() => import('./VerifiedXpPanel'));
const InviteCard = lazy(() => import('./InviteCard'));
const FriendDetail = lazy(() => import('./FriendDetail'));
const ChatSetup = lazy(() => import('./ChatSetup'));
const Portrait = lazy(() => import('./FriendAvatar'));
const diligenceEnabled = (import.meta as ImportMeta & { env: { VITE_CHAT_ENABLED?: string; VITE_DILIGENCE_ENABLED?: string } }).env.VITE_CHAT_ENABLED === 'true'
  && (import.meta as ImportMeta & { env: { VITE_DILIGENCE_ENABLED?: string } }).env.VITE_DILIGENCE_ENABLED === 'true';

const FriendActivities =
  (import.meta as ImportMeta & { env: { VITE_PRIVATE_EVENTS_ENABLED?: string } }).env.VITE_PRIVATE_EVENTS_ENABLED === 'true' ||
  (import.meta as ImportMeta & { env: { VITE_FRIEND_CHALLENGES_ENABLED?: string } }).env.VITE_FRIEND_CHALLENGES_ENABLED === 'true'
    ? lazy(() => import('./FriendActivities')) : null;

/** Gọi Gateway /v1/friends (test tiêm bản giả). `today` = ngày địa phương để tính tuần của nhiệm vụ chung */
export interface FriendsApi {
  list(today: string): Promise<FriendsResponse>;
  invite(): Promise<FriendInvite>;
  accept(code: string, today: string): Promise<FriendQuest>;
  setGoal(id: string, goalMinutes: number, today: string): Promise<FriendQuest>;
  remove(id: string): Promise<void>;
}

export const gatewayApi: FriendsApi = {
  list: (today) => request(`/v1/friends?today=${today}`, { schema: FriendsResponseSchema }),
  invite: () => request('/v1/friends/invite', { method: 'POST', schema: FriendInviteResponseSchema }),
  accept: (code, today) => request(`/v1/friends/accept?today=${today}`, { body: { code }, schema: FriendQuestSchema }),
  setGoal: (id, goalMinutes, today) => request(`/v1/friends/${id}/goal?today=${today}`, { method: 'PUT', body: { goalMinutes }, schema: FriendQuestSchema }),
  remove: async (id) => void (await request(`/v1/friends/${id}`, { method: 'DELETE', schema: FriendRemoveResponseSchema }))
};

type T = ReturnType<typeof useT>;
/** Danh sách dài hơn mức này thì gập lại; dài hơn mức sau thì có ô lọc tên */
const FIRST = 5;
const FILTER_FROM = 9;

/** Có bạn mới từ lời mời, gợi ý hay mã mời: GIỮ TRÙNG TÊN với mfe-social/src/friends/Discovery.tsx */
const CHANGED = 'becutit:friends-changed';

function errText(e: unknown, t: T): string {
  const x = e as { kind?: string; status?: number };
  if (x?.kind === 'offline' || x?.kind === 'timeout') return t('offline');
  return t(x?.status === 429 ? 'err.rate' : 'err.other');
}

/** "Hòa" tìm được bằng "hoa" */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');

function ChatBubbleIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
    </svg>
  );
}

/** Một người bạn, một hàng: ảnh, tên, tiến độ chung, nhắn tin. Việc ít dùng (đổi mục tiêu, hủy kết bạn) nằm sau ⋯. */
function Friend({ f, t, messagingEnabled, children }: { f: FriendQuest; t: T; messagingEnabled: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { totalMinutes: total, goalMinutes: goal } = f.quest;
  const we = t('questWe', { total, goal });
  return (
    <section className="row" aria-label={t('questTitle', { name: f.displayName })}>
      <div className="profile-meta" style={{ flex: '1 1 0' }}>
        <Suspense fallback={<AvatarCircle cls="avatar" name={f.displayName} px={42} />}>
          <Portrait kind="friend" id={f.id} name={f.displayName} />
        </Suspense>
        <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <h3>{f.displayName}</h3>
          {f.questActive !== false && (
            <>
              <p>{we}</p>
              {/* Một thanh “chúng ta” — không tách màu theo người để không thành so sánh ai hơn ai */}
              <div className="qbar" style={{ height: 5, marginTop: 6, maxWidth: 165 }} role="progressbar" aria-valuenow={total} aria-valuemin={0} aria-valuemax={goal} aria-label={we}>
                <div style={{ width: `${Math.min(100, Math.round((total / goal) * 100))}%` }} />
              </div>
            </>
          )}
        </div>
      </div>
      {messagingEnabled && (
        <Link
          to={`/tin-nhan/ban-be/${f.id}`}
          className="quiet icon-btn"
          aria-label={t('messageFriend', { name: f.displayName })}
          style={{ border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' }}
        >
          <ChatBubbleIcon />
        </Link>
      )}
      <button type="button" className="quiet icon-btn" aria-label={t('options', { name: f.displayName })} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span aria-hidden="true">⋯</span>
      </button>
      {open && <Suspense fallback={null}>{children}</Suspense>}
    </section>
  );
}

/**
 * GĐ4c — Bạn học hợp tác (tab Bạn bè). Người trước, việc sau: danh sách bạn, gợi ý, rồi hoạt động chung và thẻ mời.
 * Không có bảng xếp hạng (D7): mỗi cặp bạn một nhiệm vụ tuần chung “chúng ta”.
 */
export function FriendsPanel({ api = gatewayApi, messagingEnabled = false, suggestions, onCount, searchQuery }: { api?: FriendsApi; messagingEnabled?: boolean; suggestions?: ReactNode; onCount?: (friends: number) => void; searchQuery?: string }) {
  const t = useT();
  const [data, setData] = useState<FriendsResponse | null>(null);
  const [load, setLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [loadErr, setLoadErr] = useState('');
  const [loadOffline, setLoadOffline] = useState(false);
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState('');
  /** Thao tác đang chờ server (null = rảnh). Ref chặn đồng bộ: hai lần chạm trước khi kịp vẽ lại vẫn chỉ gửi một yêu cầu */
  const [busy, setBusyState] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  /** Tên người vừa kết bạn bằng mã. Giữ ở đây vì thẻ mời đổi chỗ khi tab có người bạn đầu tiên */
  const [added, setAdded] = useState('');
  const alive = useRef(true);
  const today = () => dayKey(new Date());

  const refresh = async () => {
    try {
      const d = await api.list(today());
      if (!alive.current) return;
      setData(d);
      onCount?.(d.displayName ? d.friends.length : 0);
      setLoad('ok');
    } catch (e) {
      if (!alive.current) return;
      setLoadErr(errText(e, t) === t('err.other') ? t('failed') : errText(e, t));
      setLoadOffline(errText(e, t) === t('offline'));
      setLoad('error');
    }
  };

  useEffect(() => {
    alive.current = true;
    void refresh();
    const changed = (e: Event) => (e as CustomEvent).detail !== 'panel' && void refresh();
    window.addEventListener(CHANGED, changed);
    return () => {
      alive.current = false;
      window.removeEventListener(CHANGED, changed);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (what: string, fn: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyState(what);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError(errText(e, t));
    } finally {
      // giữ khóa tới khi danh sách mới về, để nút không bật lại trên dữ liệu cũ
      await refresh();
      busyRef.current = false;
      if (alive.current) setBusyState(null);
    }
  };

  if (load === 'loading') return <EmptyState mood="suy-nghi" size={80} title={t('loading')} />;
  if (load === 'error' || !data)
    return (
      <EmptyState
        mood={loadOffline ? 'ngu' : 'buon'}
        tone="error"
        size={80}
        title={loadErr}
        action={
          <button type="button" className="quiet block" onClick={() => (setLoad('loading'), void refresh())}>
            {t('retry')}
          </button>
        }
      />
    );

  if (!data.displayName) return (
    <section className="card stack">
      <Link className="cta" to="/ban-be/tim">{t('nameSetupLink')}</Link>
    </section>
  );

  const { friends } = data;
  const activeFilter = searchQuery ?? filter;
  const wanted = plain(activeFilter.trim());
  const found = wanted ? friends.filter((f) => plain(f.displayName).includes(wanted)) : friends;
  const shown = all || wanted ? found : found.slice(0, FIRST);
  const invite = (
    <Suspense fallback={null}>
      <InviteCard
        invite={data.invite}
        api={api}
        today={today}
        lead={friends.length === 0}
        onChanged={refresh}
        onAdded={(name) => {
          setAdded(name);
          window.dispatchEvent(new CustomEvent(CHANGED, { detail: 'panel' }));
        }}
      />
    </Suspense>
  );

  return (
    <div className="stack friends-stack">
      {added && <p role="status" className="msg ok">{t('acceptOk', { name: added })}</p>}
      {messagingEnabled && friends.length > 0 && (
        <Suspense fallback={null}>
          <ChatSetup />
        </Suspense>
      )}
      {friends.length === 0 ? (
        <>
          <EmptyState mood="chao" size={112} title={t('empty')} />
          {invite}
        </>
      ) : (
        <section className="card friend-list" aria-labelledby="friends-title">
          <h2 id="friends-title" className="m-0" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>{t('friends')}</span>{' '}
            <span
              style={{
                borderRadius: 999,
                background: 'var(--ct-surface-2)',
                color: 'var(--ct-accent)',
                fontSize: 12,
                fontWeight: 600,
                minWidth: 23,
                padding: '1px 6px',
                textAlign: 'center',
                lineHeight: 1.4
              }}
            >
              {friends.length}
            </span>
          </h2>
          {searchQuery === undefined && friends.length >= FILTER_FROM && (
            <input type="search" className="field" aria-label={t('filter')} placeholder={t('filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
          )}
          <div className="rows">
            {shown.map((f) => (
              <Friend key={f.id} f={f} t={t} messagingEnabled={messagingEnabled}>
                <FriendDetail
                  f={f}
                  busy={busy !== null}
                  pending={busy === `goal:${f.id}` ? 'goal' : busy === `remove:${f.id}` ? 'remove' : null}
                  onGoal={(g) => void run(`goal:${f.id}`, () => api.setGoal(f.id, g, today()))}
                  onRemove={() => void run(`remove:${f.id}`, () => api.remove(f.id))}
                />
              </Friend>
            ))}
          </div>
          {found.length === 0 && <p role="status" className="note m-0">{t('filterNone')}</p>}
          {found.length > shown.length && (
            <button type="button" className="quiet block" onClick={() => setAll(true)}>{t('all', { n: found.length })}</button>
          )}
          {error && <p role="alert" className="msg error">{error}</p>}
        </section>
      )}
      {suggestions}
      {messagingEnabled && FriendActivities && (
        <Suspense fallback={null}>
          <FriendActivities friends={friends} />
        </Suspense>
      )}
      {((diligenceEnabled && messagingEnabled) || data.verifiedXpShared) && (
        <Suspense fallback={null}>
          <VerifiedXpPanel name={data.displayName} friends={friends} enabled={diligenceEnabled && messagingEnabled} />
        </Suspense>
      )}
      {((diligenceEnabled && messagingEnabled) || data.diligenceShared) && (
        <Suspense fallback={null}>
          <DiligencePanel friends={friends} enabled={diligenceEnabled && messagingEnabled} />
        </Suspense>
      )}
      {friends.length > 0 && invite}
    </div>
  );
}

export default FriendsPanel;
