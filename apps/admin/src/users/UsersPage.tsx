import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { ProfileNoticeReasonSchema, USER_LOCK_REASON, type AdminUserDetail, type AdminUserItem, type ProfileNoticeReason, type StaffRoleValue, type UserStatus } from '@vietlearning/contracts/api';
import { appChannelLabel, versionOfBuild } from '../appClients.js';
import { useI18n } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { can, errorText } from '../session.js';
import { UserAvatar } from './UserAvatar.js';
import { CreateLearnerDialog } from './CreateLearnerDialog.js';

const STATUSES: UserStatus[] = ['active', 'locked', 'pending_deletion'];
type Kind = AdminUserItem['kind'];
type T = ReturnType<typeof useI18n>['t'];

const nameOf = (t: T, u: AdminUserItem) =>
  u.displayName ?? u.username ?? t(u.kind === 'guest' ? 'userGuestName' : 'userAccountName', { id: u.id.slice(0, 8) });
const when = (iso: string) => new Date(iso).toLocaleString();
const appsOf = (t: T, apps: NonNullable<AdminUserDetail['apps']>) =>
  apps
    .map((a) => {
      const app = appChannelLabel(t, a.channel);
      const version = versionOfBuild(a.build) ?? (a.build === null ? null : `build ${a.build}`);
      const at = new Date(a.lastUsedAt).toLocaleDateString();
      return version ? t('userAppLine', { app, version, at }) : t('userAppLineNoVersion', { app, at });
    })
    .join('; ') || t('userNoApps');
const noticeText = (t: T, n: NonNullable<AdminUserDetail['profileNotices']>[number]) =>
  t('userNoticeLine', {
    what: t(n.kind === 'change' ? 'userNoticeKind_change' : 'userNoticeKind_removed'),
    reason: t(`userNoticeReason_${n.reason}`),
    at: new Date(n.createdAt).toLocaleDateString(),
    state: t(n.doneAt ? 'userNoticeDone' : n.seenAt ? 'userNoticeSeen' : 'userNoticeWaiting')
  });
const statusChip = (s: UserStatus) => (s === 'active' ? 'chip st-done' : 'chip st-warn');

/** Tài khoản người học (S4.2): tìm, lọc, tải thêm; mở dòng ⇒ chi tiết trong hộp thoại. */
export function UsersPage({ client, roles }: { client: AdminClient; roles: readonly StaffRoleValue[] }) {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const [status, setStatus] = useState<UserStatus | ''>('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [chatRestricted, setChatRestricted] = useState<'' | 'true' | 'false'>('');
  const [items, setItems] = useState<AdminUserItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<{ text: string; after: string | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleted, setDeleted] = useState(false);
  // Bỏ kết quả của lần tải cũ khi bộ lọc đổi nhanh
  const seq = useRef(0);
  // Đổi ngôn ngữ KHÔNG được tải lại danh sách
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(
    async (after: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setFailed(null);
      try {
        const r = await client.users({
          q: q || undefined,
          status: status || undefined,
          kind: kind || undefined,
          chatRestricted: chatRestricted || undefined,
          cursor: after ?? undefined
        });
        if (mine !== seq.current) return;
        setItems((prev) => {
          if (!after) return r.items;
          const seen = new Set(prev.map((i) => i.id));
          return [...prev, ...r.items.filter((i) => !seen.has(i.id))];
        });
        setCursor(r.nextCursor);
      } catch (e) {
        if (mine === seq.current) setFailed({ text: errorText(tRef.current, e), after });
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [client, q, status, kind, chatRestricted]
  );

  useEffect(() => {
    setItems([]);
    setCursor(null);
    void load(null);
  }, [load]);

  const filtered = Boolean(q || status || kind || chatRestricted);
  const resetFilters = () => {
    setInput('');
    setQ('');
    setStatus('');
    setKind('');
    setChatRestricted('');
    setTooShort(false);
  };

  const search = (e: FormEvent) => {
    e.preventDefault();
    const next = input.trim();
    if (next.length === 1) return setTooShort(true);
    setTooShort(false);
    // Bấm Tìm lại với cùng từ khóa vẫn phải tải lại
    if (next === q) void load(null);
    else setQ(next);
  };

  const onUpdated = useCallback(
    (d: AdminUserDetail) =>
      setItems((prev) => prev.map((i) => (i.id === d.id ? { ...i, status: d.status, displayName: d.displayName, chatRestricted: d.chatRestricted } : i))),
    []
  );

  return (
    <div className="split">
      <section aria-labelledby="users-h" className="ops-panel list">
        <h2 id="users-h" className="sr-only">{t('usersTitle')}</h2>
        {can.lockUsers(roles) && (loading || failed || items.length > 0 || filtered) ? (
          <header className="ops-panel-actions">
            <Button onClick={() => setCreating(true)}>{t('userCreate')}</Button>
          </header>
        ) : null}
        {deleted ? <p role="status">{t('userDeleted')}</p> : null}
        <form className="users-search" role="search" onSubmit={search} noValidate>
          <label htmlFor="users-q">{t('userSearchLabel')}</label>
          <div className="users-search-row">
            <input id="users-q" type="search" value={input} maxLength={120} autoComplete="off"
              aria-invalid={tooShort || undefined} aria-describedby={tooShort ? 'users-q-error' : undefined}
              onChange={(e) => setInput(e.target.value)} />
            <Button type="submit">{t('userSearchBtn')}</Button>
          </div>
          {tooShort ? <p id="users-q-error" role="alert" className="error">{t('userSearchMinError')}</p> : null}
        </form>
        <div className="filters">
          <label>
            {t('userFilterStatus')}
            <select value={status} onChange={(e) => setStatus(e.target.value as UserStatus | '')}>
              <option value="">{t('all')}</option>
              {STATUSES.map((s) => <option key={s} value={s}>{t(`userStatus_${s}`)}</option>)}
            </select>
          </label>
          <label>
            {t('userFilterKind')}
            <select value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
              <option value="">{t('all')}</option>
              <option value="account">{t('userKind_account')}</option>
              <option value="guest">{t('userKind_guest')}</option>
            </select>
          </label>
          <label>
            {t('userFilterChatRestricted')}
            <select value={chatRestricted} onChange={(e) => setChatRestricted(e.target.value as '' | 'true' | 'false')}>
              <option value="">{t('all')}</option>
              <option value="true">{t('userChatFilterYes')}</option>
              <option value="false">{t('userChatFilterNo')}</option>
            </select>
          </label>
        </div>
        <ul className="items">
          {items.map((u) => (
            <li key={u.id}>
              <button type="button" className="item" aria-current={selected === u.id ? 'true' : undefined} onClick={() => setSelected(u.id)}>
                <span className="row between">
                  <span className="excerpt">{nameOf(t, u)}</span>
                  <span className="row gap">
                    {u.chatRestricted ? <span className="chip st-warn">{t('chatRestrictedNow')}</span> : null}
                    <span className={statusChip(u.status)}>{t(`userStatus_${u.status}`)}</span>
                  </span>
                </span>
                <span className="muted small">
                  {t(`userKind_${u.kind}`)} · {t('userCreatedAt')}: {when(u.createdAt)} · {t('userLastActive')}: {u.lastActiveAt ? when(u.lastActiveAt) : t('userNeverActive')}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {failed ? (
          <div role="alert" className="error">
            {failed.text} <button type="button" className="linklike" onClick={() => void load(failed.after)}>{t('retry')}</button>
          </div>
        ) : null}
        {!loading && !failed && items.length === 0 ? (
          <div className="content-empty">
            <p><strong>{t(filtered ? 'usersEmpty' : 'usersNoAccounts')}</strong></p>
            {filtered
              ? <Button variant="secondary" onClick={resetFilters}>{t('usersResetFilters')}</Button>
              : can.lockUsers(roles)
                ? <Button onClick={() => setCreating(true)}>{t('userCreate')}</Button>
                : <Button variant="secondary" onClick={() => void load(null)}>{t('refreshList')}</Button>}
          </div>
        ) : null}
        {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
        {cursor && !loading && !failed ? <Button variant="secondary" onClick={() => void load(cursor)}>{t('loadMore')}</Button> : null}
      </section>
      <CaseDialog open={selected !== null} closeDisabled={deleting} onClose={() => setSelected(null)}>
        {selected ? (
          <UserDetail key={selected} client={client} id={selected} roles={roles} onUpdated={onUpdated}
            onDeleting={setDeleting}
            onDeleted={(id) => {
              setSelected((current) => current === id ? null : current);
              setItems((prev) => prev.filter((item) => item.id !== id));
              setDeleted(true);
              void load(null);
            }} />
        ) : null}
      </CaseDialog>
      {creating ? <CreateLearnerDialog client={client} onClose={() => setCreating(false)} onCreated={() => void load(null)} /> : null}
    </div>
  );
}

type Step = 'view' | 'reason' | 'confirmLock' | 'confirmUnlock' | 'confirmLiftChat' | 'remindAvatar' | 'remindName' | 'confirmAvatar' | 'confirmName' | 'confirmHandle' | 'confirmDelete';
type Done = 'userLockedDone' | 'userUnlockedDone' | 'userChatLiftedDone' | 'userChatLiftNone' | 'userAvatarRemovedDone' | 'userNameResetDone' | 'userHandleResetDone' | 'userNoticeSentDone';

/** Chi tiết một tài khoản. Mỗi lần GET ghi một dòng nhật ký `user.view`: chỉ tải khi mở, đổi ngôn ngữ không tải lại. */
function UserDetail({ client, id, roles, onUpdated, onDeleting, onDeleted }: {
  client: AdminClient;
  id: string;
  roles: readonly StaffRoleValue[];
  onUpdated: (d: AdminUserDetail) => void;
  onDeleting: (value: boolean) => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useI18n();
  const [d, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('view');
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  /** Lý do gửi người học, chọn từ danh sách có sẵn: không gõ tự do nên không lỡ viết lời nặng */
  const [why, setWhy] = useState<ProfileNoticeReason>('offensive');
  const [reasonBad, setReasonBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const sending = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;
  // Đổi bước thì đưa tiêu điểm bàn phím vào bước mới
  const stepRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step !== 'view') stepRef.current?.querySelector<HTMLElement>('input, textarea, select, button')?.focus();
  }, [step]);

  const load = useCallback(() => {
    let live = true;
    setError(null);
    client
      .user(id)
      .then((r) => live && setDetail(r))
      .catch((e) => live && setError(errorText(tRef.current, e)));
    return () => {
      live = false;
    };
  }, [client, id]);
  useEffect(() => load(), [load]);

  if (error)
    return (
      <div role="alert" className="error">
        {error} <button type="button" className="linklike" onClick={() => load()}>{t('retry')}</button>
      </div>
    );
  if (!d) return <p role="status" className="muted">{t('loading')}</p>;

  const go = (next: Step) => {
    setCode('');
    setActionError(null);
    setDone(null);
    setStep(next);
  };
  const deleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || !/^\d{6}$/.test(code)) return;
    sending.current = true;
    setBusy(true);
    onDeleting(true);
    setActionError(null);
    try {
      await client.deleteUser(id, code);
      onDeleted(id);
    } catch (err) {
      setCode('');
      setActionError(err instanceof AdminRequestError && err.code === 'totp_invalid'
        ? tRef.current('errTotp')
        : errorText(tRef.current, err));
      stepRef.current?.querySelector('input')?.focus();
    } finally {
      sending.current = false;
      setBusy(false);
      onDeleting(false);
    }
  };
  const send = async (call: () => Promise<AdminUserDetail>, ok: Done) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const next = await call();
      setDetail(next);
      onUpdated(next);
      setStep('view');
      setReason('');
      setDone(ok);
    } catch (e) {
      // Giữ nguyên bước và lý do đã nhập để thử lại
      setActionError(errorText(tRef.current, e));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const liftChat = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const r = await client.chatLift(id);
      const next = await client.user(id);
      setDetail(next);
      onUpdated(next);
      setStep('view');
      setDone(r.lifted > 0 ? 'userChatLiftedDone' : 'userChatLiftNone');
    } catch (e) {
      setActionError(errorText(tRef.current, e));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const toConfirm = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < USER_LOCK_REASON.min) return setReasonBad(true);
    setReasonBad(false);
    go('confirmLock');
  };

  const name = nameOf(t, d);
  const owner = can.lockUsers(roles);
  const target = step === 'remindAvatar' || step === 'confirmAvatar' ? 'avatar' : 'name';
  const removal = target === 'avatar'
    ? { title: t('userAvatarRemoveTitle'), body: t('userAvatarRemoveBody', { name }), btn: t('userAvatarRemoveConfirm'), run: () => send(() => client.removeUserAvatar(id, why), 'userAvatarRemovedDone') }
    : { title: t('userNameResetTitle'), body: t('userNameResetBody', { name }), btn: t('userNameResetConfirm'), run: () => send(() => client.resetUserName(id, why), 'userNameResetDone') };
  const handleReset = { title: t('userHandleResetTitle'), body: t('userHandleResetBody', { handle: d.handle ?? '' }), btn: t('userHandleResetConfirm'), run: () => send(() => client.resetUserHandle(id), 'userHandleResetDone') };
  const row = (label: string, value: ReactNode) => (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );

  return (
    <article aria-labelledby="user-h" className="card">
      <p className="eyebrow">{t('userDetailTitle')}</p>
      <h2 id="user-h">{name}</h2>
      <p className="row gap">
        <span className={statusChip(d.status)}>{t(`userStatus_${d.status}`)}</span>
        <span className="chip">{t(`userKind_${d.kind}`)}</span>
      </p>

      <section className="ops-block ops-block-ctx" aria-labelledby="user-id-h">
        <h3 id="user-id-h">{t('userSectionIdentity')}</h3>
        <dl className="ctx">
          {row(t('userFieldId'), d.id)}
          {row(t('userFieldDisplayName'), d.displayName ?? t('userNone'))}
          {row(t('userFieldUsername'), d.username ?? t('userNone'))}
          {row(t('userFieldHandle'), d.handle ?? t('userNone'))}
          {row(t('userFieldIdentities'), d.identities.map((i) => `${t(`userProvider_${i.provider}`)}${i.display ? ` (${i.display})` : ''}`).join(', ') || t('userNoIdentities'))}
          {row(t('userCreatedAt'), when(d.createdAt))}
          {row(t('userLastActive'), d.lastActiveAt ? when(d.lastActiveAt) : t('userNeverActive'))}
          {row(t('userFieldSessions'), d.activeSessions)}
          {d.apps ? row(t('userFieldApps'), appsOf(t, d.apps)) : null}
          {d.hasAvatar === undefined ? null : row(t('userFieldAvatar'), !d.hasAvatar ? t('userAvatarNo') : owner ? <UserAvatar client={client} id={id} name={name} /> : t('userAvatarYes'))}
          {d.profileNotices?.map((n) => <Fragment key={n.target}>{row(t(n.target === 'avatar' ? 'userNoticeAvatar' : 'userNoticeName'), noticeText(t, n))}</Fragment>)}
          {d.lock ? row(t('userFieldLockedAt'), when(d.lock.at)) : null}
          {d.lock ? row(t('userFieldLockReason'), d.lock.reason) : null}
          {d.deleteAt ? row(t('userFieldDeleteAt'), when(d.deleteAt)) : null}
        </dl>
      </section>

      <section className="ops-block ops-block-ctx" aria-labelledby="user-act-h">
        <h3 id="user-act-h">{t('userSectionActivity')}</h3>
        <dl className="ctx">
          {row(t('userFieldLevel'), d.level)}
          {row(t('userFieldXp'), d.xp)}
          {row(t('userFieldLessons'), d.lessonsCompleted)}
          {row(t('userFieldActiveDays'), d.activeDays)}
          {row(t('userFieldFriends'), d.friends)}
          {row(t('userFieldFeedback'), d.feedbackCount)}
          {row(t('userFieldReports'), d.reportsAgainst)}
          {row(t('userFieldChatRestricted'), t(d.chatRestricted ? 'userChatRestrictedYes' : 'userChatRestrictedNo'))}
          {d.chatRestriction ? row(t('userFieldChatRestrictedUntil'), d.chatRestriction.until ? when(d.chatRestriction.until) : t('chatForever')) : null}
          {d.chatRestriction ? row(t('userFieldChatRestrictedReason'), d.chatRestriction.reason) : null}
        </dl>
      </section>

      <p role="status">{done ? t(done) : ''}</p>

      {!owner ? <p className="muted">{t('userOwnerOnly')}</p> : (
        <div ref={stepRef}>
          {step === 'view' ? (
            <div className="row gap">
              {d.lock
                ? <Button variant="secondary" onClick={() => go('confirmUnlock')}>{t('userUnlockBtn')}</Button>
                : <Button variant="secondary" onClick={() => go('reason')}>{t('userLockBtn')}</Button>}
              {d.chatRestricted
                ? <Button variant="secondary" onClick={() => go('confirmLiftChat')}>{t('userLiftChatBtn')}</Button>
                : null}
              {d.profileNotices && d.hasAvatar ? <Button variant="secondary" onClick={() => go('remindAvatar')}>{t('userRemindAvatarBtn')}</Button> : null}
              {d.profileNotices && d.displayName && d.displayName !== (d.handle ?? 'Người học')
                ? <Button variant="secondary" onClick={() => go('remindName')}>{t('userRemindNameBtn')}</Button>
                : null}
              {d.handle ? <Button variant="secondary" onClick={() => go('confirmHandle')}>{t('userHandleResetBtn')}</Button> : null}
              <Button variant="secondary" onClick={() => go('confirmDelete')}>{t('userDelete')}</Button>
            </div>
          ) : step === 'confirmDelete' ? (
            <CaseDialog open labelledBy="user-delete-h" onClose={() => go('view')} closeDisabled={busy} className="release-confirm">
            <form className="users-confirm" onSubmit={(event) => void deleteAccount(event)}>
              <h2 id="user-delete-h">{t('userDeleteTitle')}</h2>
              <p>{t('userDeleteBody', { name })}</p>
              <label>
                {t('userDeleteTotp')}
                <input inputMode="numeric" autoComplete="one-time-code" required maxLength={6} pattern="[0-9]{6}" readOnly={busy}
                  value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ''))} />
              </label>
              {actionError ? <p role="alert" className="error">{actionError}</p> : null}
              <p className="row gap">
                <Button type="button" variant="secondary" disabled={busy} onClick={() => go('view')}>{t('userCancelBtn')}</Button>
                <Button type="submit" variant="danger" busy={busy} disabled={code.length !== 6}>{t('userDeleteConfirm')}</Button>
              </p>
            </form>
            </CaseDialog>
          ) : step === 'reason' ? (
            <form className="users-confirm" onSubmit={toConfirm} noValidate>
              <label htmlFor="user-reason">{t('userLockReasonLabel')}</label>
              <textarea id="user-reason" rows={3} value={reason} maxLength={USER_LOCK_REASON.max} aria-describedby="user-reason-hint"
                aria-invalid={reasonBad || undefined} onChange={(e) => setReason(e.target.value)} />
              <p id="user-reason-hint" className="muted small">{reason.length}/{USER_LOCK_REASON.max} · {t('userLockReasonHint')}</p>
              {reasonBad ? <p role="alert" className="error">{t('userLockReasonError', { min: USER_LOCK_REASON.min, max: USER_LOCK_REASON.max })}</p> : null}
              <p className="row gap">
                <Button type="submit">{t('userContinueBtn')}</Button>
                <Button type="button" variant="secondary" onClick={() => go('view')}>{t('userCancelBtn')}</Button>
              </p>
            </form>
          ) : step === 'confirmHandle' ? (
            <div className="users-confirm" role="group" aria-labelledby="user-confirm-h">
              <h3 id="user-confirm-h">{handleReset.title}</h3>
              <p>{handleReset.body}</p>
              {actionError ? <p role="alert" className="error">{actionError}</p> : null}
              <p className="row gap">
                <Button variant="danger" disabled={busy} onClick={() => void handleReset.run()}>{handleReset.btn}</Button>
                <Button variant="secondary" disabled={busy} onClick={() => go('view')}>{t('userCancelBtn')}</Button>
              </p>
            </div>
          ) : step === 'remindAvatar' || step === 'remindName' ? (
            <form className="users-confirm" aria-labelledby="user-confirm-h" onSubmit={(e) => { e.preventDefault(); void send(() => client.sendProfileNotice(id, target, why), 'userNoticeSentDone'); }}>
              <h3 id="user-confirm-h">{t(target === 'avatar' ? 'userRemindAvatarTitle' : 'userRemindNameTitle')}</h3>
              <p>{t('userRemindBody')}</p>
              <label htmlFor="user-notice-reason">{t('userNoticeReasonLabel')}</label>
              <select id="user-notice-reason" value={why} disabled={busy} onChange={(e) => setWhy(e.target.value as ProfileNoticeReason)}>
                {ProfileNoticeReasonSchema.options.map((r) => <option key={r} value={r}>{t(`userNoticeReason_${r}`)}</option>)}
              </select>
              {actionError ? <p role="alert" className="error">{actionError}</p> : null}
              <p className="row gap">
                <Button type="submit" disabled={busy}>{t('userRemindSend')}</Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => go('view')}>{t('userCancelBtn')}</Button>
              </p>
              <p className="muted small">
                {t('userRemovalHint')}{' '}
                <button type="button" className="linklike" disabled={busy} onClick={() => go(target === 'avatar' ? 'confirmAvatar' : 'confirmName')}>
                  {t(target === 'avatar' ? 'userAvatarRemoveBtn' : 'userNameResetBtn')}
                </button>
              </p>
            </form>
          ) : step === 'confirmAvatar' || step === 'confirmName' ? (
            <div className="users-confirm" role="group" aria-labelledby="user-confirm-h">
              <h3 id="user-confirm-h">{removal.title}</h3>
              <p>{removal.body}</p>
              <p>{t('userNoticeReasonShown', { reason: t(`userNoticeReason_${why}`) })}</p>
              {actionError ? <p role="alert" className="error">{actionError}</p> : null}
              <p className="row gap">
                <Button variant="danger" disabled={busy} onClick={() => void removal.run()}>{removal.btn}</Button>
                <Button variant="secondary" disabled={busy} onClick={() => go(target === 'avatar' ? 'remindAvatar' : 'remindName')}>{t('userCancelBtn')}</Button>
              </p>
            </div>
          ) : step === 'confirmLiftChat' ? (
            <div className="users-confirm" role="group" aria-labelledby="user-confirm-h">
              <h3 id="user-confirm-h">{t('userLiftChatConfirmTitle')}</h3>
              <p>{t('userLiftChatConfirmBody', { name })}</p>
              {actionError ? <p role="alert" className="error">{actionError}</p> : null}
              <p className="row gap">
                <Button variant="primary" disabled={busy} onClick={() => void liftChat()}>{t('userLiftChatConfirmBtn')}</Button>
                <Button variant="secondary" disabled={busy} onClick={() => go('view')}>{t('userCancelBtn')}</Button>
              </p>
            </div>
          ) : (
            <div className="users-confirm" role="group" aria-labelledby="user-confirm-h">
              <h3 id="user-confirm-h">{step === 'confirmLock' ? t('userLockConfirmTitle') : t('userUnlockBtn')}</h3>
              {step === 'confirmLock' ? (
                <>
                  <p>{t('userLockConfirmAccount', { name })}</p>
                  <p>{t('userLockConfirmReason', { reason: reason.trim() })}</p>
                  <p>{t('userLockConsequence')}</p>
                </>
              ) : <p>{t('userUnlockConfirmBody', { name })}</p>}
              {actionError ? <p role="alert" className="error">{actionError}</p> : null}
              <p className="row gap">
                <Button variant={step === 'confirmLock' ? 'danger' : 'primary'} disabled={busy}
                  onClick={() => void (step === 'confirmLock' ? send(() => client.lockUser(id, reason.trim()), 'userLockedDone') : send(() => client.unlockUser(id), 'userUnlockedDone'))}>
                  {step === 'confirmLock' ? t('userLockConfirmBtn') : t('userUnlockConfirmBtn')}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => go(step === 'confirmLock' ? 'reason' : 'view')}>{t('userCancelBtn')}</Button>
              </p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
