import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { request } from '@vietlearning/api-client';
import {
  FriendInviteResponseSchema,
  FriendQuestSchema,
  FriendRemoveResponseSchema,
  FriendsResponseSchema,
  QUEST_GOAL_OPTIONS,
  type FriendInvite,
  type FriendQuest,
  type FriendsResponse
} from '@vietlearning/contracts/api';
import { dayKey, useLearner } from '@vietlearning/state';
import { AvatarCircle, EmptyState } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { BusyLabel, Spinner } from '../common/ui';
import { useT } from './i18n';

const DiligencePanel = lazy(() => import('./DiligencePanel'));
const VerifiedXpPanel = lazy(() => import('./VerifiedXpPanel'));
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

const gatewayApi: FriendsApi = {
  list: (today) => request(`/v1/friends?today=${today}`, { schema: FriendsResponseSchema }),
  invite: () => request('/v1/friends/invite', { method: 'POST', schema: FriendInviteResponseSchema }),
  accept: (code, today) => request(`/v1/friends/accept?today=${today}`, { body: { code }, schema: FriendQuestSchema }),
  setGoal: (id, goalMinutes, today) => request(`/v1/friends/${id}/goal?today=${today}`, { method: 'PUT', body: { goalMinutes }, schema: FriendQuestSchema }),
  remove: async (id) => void (await request(`/v1/friends/${id}`, { method: 'DELETE', schema: FriendRemoveResponseSchema }))
};

type T = ReturnType<typeof useT>;
type Msg = { kind: 'ok' | 'error'; text: string } | null;
/** Lớp của giao diện mới (cu-social.css): nút chính/phụ, ô nhập */
const cta = 'cta block';
const quiet = 'quiet block';
const input = 'field';

/** Có bạn mới từ lời mời, gợi ý hay mã mời: GIỮ TRÙNG TÊN với mfe-social/src/friends/Discovery.tsx */
const CHANGED = 'becutit:friends-changed';

/** Link mở thẳng màn nhập mã đã điền sẵn. Trong app Android origin là localhost nên dùng địa chỉ app web. */
const inviteLink = (code: string) => `${location.host === 'localhost' ? 'https://app.becutit.me' : location.origin}/moi/${code}`;

/** Mã lỗi Gateway => câu dễ hiểu (không lộ chi tiết kỹ thuật) */
function errText(e: unknown, t: T): string {
  const x = e as { kind?: string; code?: string; status?: number };
  if (x?.kind === 'offline' || x?.kind === 'timeout') return t('offline');
  if (x?.status === 429) return t('err.rate');
  const known = ['invite_invalid', 'self_invite', 'already_friends', 'friend_limit', 'display_name_required'];
  return x?.code && known.includes(x.code) ? t(`err.${x.code}` as Parameters<T>[0]) : t('err.other');
}

/** `busy` = đang có yêu cầu bất kỳ (khóa mọi nút gây thay đổi); `pending` = yêu cầu đang chạy là của thẻ này */
function Quest({ f, t, busy, pending, messagingEnabled, onGoal, onRemove }: { f: FriendQuest; t: T; busy: boolean; pending: 'goal' | 'remove' | null; messagingEnabled: boolean; onGoal: (g: number) => void; onRemove: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const q = f.quest;
  const pct = Math.min(100, Math.round((q.totalMinutes / q.goalMinutes) * 100));
  const goalId = `goal-${f.id}`;
  return (
    <section className="card friend-list" aria-label={t('questTitle', { name: f.displayName })}>
      <p className="eyebrow">
        <CuIcon id="people" />
        {t('friendEyebrow')}
      </p>
      <div className="rows">
        <article className="row">
          <div className="profile-meta">
            <Suspense fallback={<AvatarCircle cls="avatar" name={f.displayName} />}>
              <Portrait kind="friend" id={f.id} name={f.displayName} />
            </Suspense>
            <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <h3>{t('questTitle', { name: f.displayName })}</h3>
              <p>{t('questWe', { total: q.totalMinutes, goal: q.goalMinutes })}</p>
            </div>
          </div>
          {messagingEnabled && (
            <Link to={`/tin-nhan/ban-be/${f.id}`} className="quiet" aria-label={t('messageFriend', { name: f.displayName })}>
              {t('messageShort')}
            </Link>
          )}
        </article>
      </div>
      {/* Một thanh “chúng ta” — không tách màu theo người để không thành so sánh ai hơn ai */}
      <div className="qbar" role="progressbar" aria-valuenow={q.totalMinutes} aria-valuemin={0} aria-valuemax={q.goalMinutes} aria-label={t('questWe', { total: q.totalMinutes, goal: q.goalMinutes })}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="quest-detail">
        <p>{q.completed ? t('questDone') : t('questLeft', { n: q.goalMinutes - q.totalMinutes })}</p>
        {q.streakWeeks > 0 && <p>{t('streak', { n: q.streakWeeks })}</p>}
        <ul className="m-0 flex list-none flex-wrap gap-x-4 p-0">
          {q.members.map((m) => (
            <li key={m.me ? 'me' : 'friend'}>{`${m.me ? t('you') : m.displayName}: ${t('mins', { n: m.minutes })}`}</li>
          ))}
        </ul>
      </div>
      <div className="goal-row">
      <label htmlFor={goalId} className="lbl">
        {t('goalLabel')}
      </label>
      <select id={goalId} className={`${input} disabled:opacity-60`} value={q.goalMinutes} disabled={busy} aria-busy={pending === 'goal'} onChange={(e) => onGoal(Number(e.target.value))}>
        {QUEST_GOAL_OPTIONS.map((n) => (
          <option key={n} value={n}>
            {t('goalOpt', { n })}
          </option>
        ))}
      </select>
      </div>
      {pending === 'goal' && (
        <p role="status" className="note flex items-center gap-2">
          <Spinner />
          {t('working')}
        </p>
      )}
      {confirm ? (
        <div className="stack" role="group">
          <p className="m-0">{t('removeConfirm', { name: f.displayName })}</p>
          <button type="button" className={cta} disabled={busy} onClick={onRemove}>
            <BusyLabel busy={pending === 'remove'} label={t('removeYes')} busyLabel={t('working')} />
          </button>
          <button type="button" className={quiet} disabled={busy} onClick={() => setConfirm(false)}>
            {t('cancel')}
          </button>
        </div>
      ) : (
        <button type="button" className={quiet} disabled={busy} onClick={() => setConfirm(true)}>
          {t('remove')}
        </button>
      )}
    </section>
  );
}

/**
 * GĐ4c — Bạn học hợp tác (chunk lười, mở từ màn Tiến độ). Không có bảng xếp hạng (D7): mỗi cặp bạn một
 * nhiệm vụ tuần chung “chúng ta”, thành viên luôn theo thứ tự cố định (mình trước).
 */
export function FriendsPanel({ api = gatewayApi, messagingEnabled = false, suggestions }: { api?: FriendsApi; messagingEnabled?: boolean; suggestions?: ReactNode }) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const [data, setData] = useState<FriendsResponse | null>(null);
  const [load, setLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [loadErr, setLoadErr] = useState('');
  const [loadOffline, setLoadOffline] = useState(false);
  const [code, setCode] = useState('');
  /** Thao tác đang chờ server (null = rảnh). Ref chặn đồng bộ: hai lần chạm trước khi kịp vẽ lại vẫn chỉ gửi một yêu cầu */
  const [busy, setBusyState] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const alive = useRef(true);
  const today = () => dayKey(new Date());

  const refresh = async () => {
    try {
      const d = await api.list(today());
      if (!alive.current) return;
      setData(d);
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

  const run = async (what: string, fn: () => Promise<Msg>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyState(what);
    setMsg(null);
    try {
      const m = await fn();
      if (alive.current) setMsg(m);
    } catch (e) {
      if (alive.current) setMsg({ kind: 'error', text: errText(e, t) });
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
          <button type="button" className={quiet} onClick={() => (setLoad('loading'), void refresh())}>
            {t('retry')}
          </button>
        }
      />
    );

  const acceptCode = (e: FormEvent) => {
    e.preventDefault();
    void run('accept', async () => {
      const f = await api.accept(code.trim(), today());
      setCode('');
      window.dispatchEvent(new CustomEvent(CHANGED, { detail: 'panel' }));
      return { kind: 'ok', text: t('acceptOk', { name: f.displayName }) };
    });
  };

  /** Có bảng chia sẻ của máy thì mở (một chạm tới Zalo, Messenger…); không có thì chép link */
  const shareInvite = async () => {
    const url = inviteLink(data.invite!.code);
    try {
      if (navigator.share) await navigator.share({ title: t('inviteTitle'), text: t('shareText'), url });
      else {
        await navigator.clipboard.writeText(url);
        if (alive.current) setCopied('link');
      }
    } catch {
      /* đóng bảng chia sẻ hoặc trình duyệt chặn chép: mã vẫn hiện để chép tay */
    }
  };

  const full = data.friends.length >= data.maxFriends;
  const status = msg && (
    <p role={msg.kind === 'error' ? 'alert' : 'status'} className={`msg ${msg.kind}`}>
      {msg.text}
    </p>
  );

  if (!data.displayName) return (
    <section className="card stack">
      <p className="note">{t('nameSetup')}</p>
      <Link className="cta" to="/ho-so/ten-hien-thi" state={{ returnTo: '/ban-be' }}>{t('nameSetupLink')}</Link>
    </section>
  );

  return (
    <div className="stack friends-stack">
      <section className="card friend-event notice-board" aria-label={t('profileEyebrow')}>
        <span aria-hidden="true" className="paper-pin" />
        <Suspense fallback={<AvatarCircle cls="avatar" name={data.displayName} />}>
          <Portrait kind="own" name={data.displayName} />
        </Suspense>
        <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <p className="eyebrow">{t('profileEyebrow')}</p>
          <h2>{t('youAre', { name: data.displayName })}</h2>
        </div>
      </section>

      {messagingEnabled && data.friends.length > 0 && (
        <Suspense fallback={null}>
          <ChatSetup />
        </Suspense>
      )}
      {messagingEnabled && FriendActivities && (
        <Suspense fallback={null}>
          <FriendActivities friends={data.friends} />
        </Suspense>
      )}
      {data.friends.length === 0 ? (
        <EmptyState mood="chao" size={112} title={t('empty')} />
      ) : (
        data.friends.map((f) => (
          <Quest
            key={f.id}
            f={f}
            t={t}
            busy={busy !== null}
            messagingEnabled={messagingEnabled}
            pending={busy === `goal:${f.id}` ? 'goal' : busy === `remove:${f.id}` ? 'remove' : null}
            onGoal={(g) => void run(`goal:${f.id}`, async () => (await api.setGoal(f.id, g, today()), null))}
            onRemove={() => void run(`remove:${f.id}`, async () => (await api.remove(f.id), null))}
          />
        ))
      )}
      {suggestions}
      {((diligenceEnabled && messagingEnabled) || data.verifiedXpShared) && (
        <Suspense fallback={null}>
          <VerifiedXpPanel name={data.displayName ?? ''} friends={data.friends} enabled={diligenceEnabled && messagingEnabled} />
        </Suspense>
      )}
      {((diligenceEnabled && messagingEnabled) || data.diligenceShared) && (
        <Suspense fallback={null}>
          <DiligencePanel friends={data.friends} enabled={diligenceEnabled && messagingEnabled} />
        </Suspense>
      )}
      {status}

      {full ? (
        <p className="card note">{t('full', { n: data.maxFriends })}</p>
      ) : (
        <>
          <section className="card invite-card" aria-labelledby="friend-invite-title">
            <header className="inset-head">
              <div>
                <p className="eyebrow">{t('inviteEyebrow')}</p>
                <h2 id="friend-invite-title">{t('inviteTitle')}</h2>
              </div>
              <span className="prop mini-detail" aria-hidden="true">
                <CuIcon id="letter-note-prop" viewBox="0 0 100 82" />
              </span>
            </header>
            {data.invite && (
              <div className="stack">
                <span className="lbl">{t('inviteCode')}</span>
                <span data-testid="friend-invite-code" className="invite-code">
                  {data.invite.code}
                </span>
                <span className="note">
                  {t('inviteExpires', { when: new Date(data.invite.expiresAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) })}
                </span>
                <button type="button" className={cta} onClick={() => void shareInvite()}>
                  {copied === 'link' ? t('linkCopied') : t('share')}
                </button>
                <button
                  type="button"
                  className={quiet}
                  onClick={() => void navigator.clipboard?.writeText(data.invite!.code).then(() => alive.current && setCopied('code'), () => undefined)}
                >
                  {copied === 'code' ? t('copied') : t('copy')}
                </button>
              </div>
            )}
            <button type="button" className={data.invite ? quiet : cta} disabled={busy !== null} onClick={() => void run('invite', async () => (setCopied(null), await api.invite(), null))}>
              <BusyLabel busy={busy === 'invite'} label={data.invite ? t('inviteNew') : t('inviteCreate')} busyLabel={t('working')} />
            </button>
          </section>

          <form className="card stack" onSubmit={acceptCode}>
            <label htmlFor="friend-code" className="lbl">
              {t('acceptLabel')}
            </label>
            <input id="friend-code" className={`${input} font-mono uppercase`} value={code} maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" onChange={(e) => setCode(e.target.value)} />
            <button type="submit" className={cta} disabled={busy !== null || code.trim().length < 8}>
              <BusyLabel busy={busy === 'accept'} label={t('acceptBtn')} busyLabel={t('working')} />
            </button>
          </form>
        </>
      )}
    </div>
  );
}

export default FriendsPanel;
