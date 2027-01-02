import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AvatarCircle } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import type { FriendRequest } from '@vietlearning/contracts/api';
import type { FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import type { SocialClient, SocialMe } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { Notice } from '../ui';
import { useT } from './discoveryI18n';
import { actionGroup, cancelTextBtn, formatMutualWhy, metaStyle, primaryRowBtn, rowStyle } from './shared';

/**
 * Danh sách bạn vừa đổi. Bên phát ghi tên mình vào `detail` để không tự tải lại (hàng "Đã là bạn" còn đứng đó).
 * mfe-learner/src/friends/FriendsPanel.tsx phát và nghe cùng sự kiện, GIỮ TRÙNG TÊN.
 */
export const FRIENDS_CHANGED_EVENT = 'becutit:friends-changed';
export const friendsChanged = (from: object | string) => window.dispatchEvent(new CustomEvent(FRIENDS_CHANGED_EVENT, { detail: from }));

/** Hai lý do tuổi là của Gateway cũ, không còn chặn (Gate.tsx hiểu y vậy) */
const READY = new Set<SocialMe['ineligible']>([null, 'minor', 'age_unknown']);
const FIRST = 5;
const STRIP = 10;
/** `id` = lời mời vừa gửi (để hủy) hoặc quan hệ bạn vừa có (để nhắn tin) */
type Mark = { is: 'busy' | 'invited' | 'accepted'; id?: string };

/**
 * Lời mời đến + Những người bạn có thể biết. Màn Thêm bạn hiện cả hai dạng hàng. Tab Bạn bè hiện riêng từng mục (`only`):
 * lời mời ở trên, gợi ý là dải thẻ lướt ngang sau danh sách bạn; ở đó lỗi hay không có gì thì ẩn vì tab còn nội dung khác.
 * Hai mục luôn tách khối, chữ trên nút khác nhau, để không ai bấm nhầm mời cả loạt khi đang trả lời lời mời.
 */
export function FriendDiscovery({ client, only, chat: chatReady = false, children }: { client: SocialClient; only?: 'requests' | 'suggestions'; chat?: boolean; children?: ReactNode }) {
  const t = useT();
  const [requests, setRequests] = useState<FriendRequest[] | null>(null);
  const [people, setPeople] = useState<FriendSuggestion[] | null>(null);
  const [chat, setChat] = useState(chatReady);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [all, setAll] = useState(false);
  const [reqError, setReqError] = useState('');
  const [suggError, setSuggError] = useState('');
  const running = useRef(new Set<string>());
  const lastClient = useRef(client);
  const requestIdsRef = useRef(new Set<string>());
  const setSectionError = (section: 'requests' | 'suggestions', text: string) =>
    (section === 'requests' ? setReqError : setSuggError)(text);
  /** mỗi lần dùng là một nguồn phát riêng */
  const [self] = useState(() => ({}));
  const changed = () => friendsChanged(self);

  useEffect(() => {
    const reload = (e: Event) => (e as CustomEvent).detail !== self && setAttempt((n) => n + 1);
    window.addEventListener(FRIENDS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(FRIENDS_CHANGED_EVENT, reload);
  }, [self]);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (lastClient.current !== client) {
      lastClient.current = client;
      requestIdsRef.current.clear();
      setRequests(null);
      setPeople(null);
      setMarks({});
      setAll(false);
      setReqError('');
      setSuggError('');
    }
    const load = () => {
      if (!alive) return;
      if (only !== 'suggestions')
        client.rest.listFriendRequests().then(
          (r) => {
            if (!alive) return;
            const nextIds = new Set(r.requests.map((req) => req.id));
            setMarks((prev) => {
              let changedMark = false;
              const next = { ...prev };
              for (const id of Object.keys(next)) {
                if (requestIdsRef.current.has(id) || nextIds.has(id)) {
                  delete next[id];
                  changedMark = true;
                }
              }
              return changedMark ? next : prev;
            });
            requestIdsRef.current = nextIds;
            setRequests(r.requests);
          },
          () => alive && setFailed(true)
        );
      // Gateway cũ chưa có, hoặc chủ app tắt: im lặng, màn vẫn dùng được
      if (only !== 'requests')
        client.rest.listFriendSuggestions().then(
          (r) => alive && setPeople(r.suggestions),
          () => alive && setPeople((l) => l ?? [])
        );
    };
    // Tab Bạn bè mở được cả khi còn là khách hay chưa đặt tên bạn bè: hỏi điều kiện trước, đừng gọi rồi nhận lỗi.
    // Màn Thêm bạn đã qua Gate nên gọi thẳng.
    if (!only) load();
    else
      client.rest.me().then(
        (me) => {
          if (!alive || !READY.has(me.ineligible)) return;
          setChat(me.chatAvailable !== false);
          load();
        },
        () => undefined
      );
    return () => {
      alive = false;
    };
  }, [client, attempt, only]);

  /** Khóa riêng từng người: chạm hai lần chỉ gửi một, còn người khác vẫn bấm được. Lỗi thì trả nút về như trước. */
  const act = async (section: 'requests' | 'suggestions', id: string, work: () => Promise<Mark | null>) => {
    if (running.current.has(id)) return;
    running.current.add(id);
    const before = marks[id];
    const mark = (next?: Mark | null) => setMarks(({ [id]: _drop, ...rest }) => (next ? { ...rest, [id]: next } : rest));
    mark({ is: 'busy' });
    setSectionError(section, '');
    try {
      mark(await work());
    } catch (e) {
      const code = errCode(e);
      mark(before);
      if (code === 'suggestion_gone' || code === 'request_not_found') {
        setPeople((l) => l && l.filter((p) => p.id !== id));
        setRequests((l) => l && l.filter((r) => r.id !== id));
        setSectionError(section, t('err.gone'));
      } else setSectionError(section, t(code === 'request_limit' ? 'err.request_limit' : isOffline(e) ? 'err.offline' : 'err.other'));
    }
    running.current.delete(id);
  };

  const answer = (r: FriendRequest, accept: boolean) =>
    act('requests', r.id, async () => {
      const friendship = await client.rest.respondFriendRequest(r.id, accept);
      if (accept) {
        changed();
        return { is: 'accepted', id: friendship };
      }
      setRequests((l) => l && l.filter((x) => x.id !== r.id));
      return null;
    });
  const invite = (p: FriendSuggestion) =>
    act('suggestions', p.id, async () => {
      const { status, requestId } = await client.rest.inviteSuggestion(p.id);
      if (status === 'pending') return { is: 'invited', id: requestId };
      changed();
      return { is: 'accepted' };
    });
  const cancel = (p: FriendSuggestion, requestId: string) =>
    act('suggestions', p.id, async () => (await client.rest.cancelFriendRequest(requestId), null));
  const dismiss = (p: FriendSuggestion) =>
    act('suggestions', p.id, async () => {
      await client.rest.dismissSuggestion(p.id);
      setPeople((l) => l && l.filter((x) => x.id !== p.id));
      return null;
    });

  const strip = only === 'suggestions';
  const shown = all ? people : people?.slice(0, strip ? STRIP : FIRST);

  return (
    <>
      {requests?.length ? (
        <section className="card friend-list" aria-labelledby="friend-requests-title">
          <h2 id="friend-requests-title" className="m-0" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>{t('requests')}</span>{' '}
            <span style={countPillStyle}>{requests.length}</span>
          </h2>
          {reqError && <Notice tone="error">{reqError}</Notice>}
          <ul className="rows m-0 list-none p-0">
            {requests.map((r) => {
              const mark = marks[r.id];
              const note = formatMutualWhy(t, r) || t('wants');
              return (
                <li key={r.id} style={requestCardStyle}>
                  <Photo client={client} kind="request" id={r.id} name={r.from.displayName} px={44} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h3 id={`p-${r.id}`} style={{ margin: 0, font: '800 17px/1.15 var(--display)', overflowWrap: 'anywhere' }}>{r.from.displayName}</h3>
                    <p className="caption m-0" style={{ marginTop: 2 }}>{note}</p>
                    <div style={requestActionsStyle}>
                      {mark?.is === 'accepted' ? (
                        <>
                          <span role="status" className="caption" style={{ alignSelf: 'center' }}>{t('accepted')}</span>
                          {chat && mark.id && <Link to={`/tin-nhan/ban-be/${mark.id}`} className="quiet" style={{ ...primaryRowBtn, flex: 1 }}>{t('message')}</Link>}
                        </>
                      ) : (
                        <>
                          <button type="button" className="quiet" style={{ ...primaryRowBtn, flex: 1 }} aria-describedby={`p-${r.id}`} disabled={mark?.is === 'busy'} onClick={() => void answer(r, true)}>
                            {t('accept')}
                          </button>
                          <button type="button" className="quiet" style={{ ...declineBtnStyle, flex: 1 }} aria-describedby={`p-${r.id}`} disabled={mark?.is === 'busy'} onClick={() => void answer(r, false)}>
                            {t('decline')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : reqError ? (
        <Notice tone="error">{reqError}</Notice>
      ) : null}
      {children}
      {failed && !only && (
        <div className="card stack">
          <Notice tone="error">{t('failed')}</Notice>
          <button type="button" className="quiet block" onClick={() => setAttempt((n) => n + 1)}>
            {t('retry')}
          </button>
        </div>
      )}
      {!only && requests?.length === 0 && people?.length === 0 && <p className="note">{t('none')}</p>}
      {people?.length ? (
        <section className="card friend-list" aria-labelledby="friend-suggestions-title" style={{ minWidth: 0 }}>
          <h2 id="friend-suggestions-title" className="m-0">{t('suggestions')}</h2>
          {suggError && <Notice tone="error">{suggError}</Notice>}
          <ul className={strip ? 'm-0 list-none' : 'rows m-0 list-none p-0'} style={strip ? track : undefined}>
            {shown!.map((p) => {
              const mark = marks[p.id];
              return (
                <Person key={p.id} client={client} kind="suggestion" id={p.id} name={p.displayName} note={formatMutualWhy(t, p)} card={strip}>
                  {mark && mark.is !== 'busy' ? (
                    <>
                      <span role="status" className="caption">{t(mark.is)}</span>
                      {mark.is === 'invited' && mark.id && (
                        <button type="button" className="quiet" style={strip ? side : cancelTextBtn} aria-describedby={`p-${p.id}`} onClick={() => void cancel(p, mark.id!)}>
                          {t('cancel')}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button type="button" className="quiet" style={strip ? main : primaryRowBtn} aria-describedby={`p-${p.id}`} disabled={!!mark} onClick={() => void invite(p)}>
                        {t(mark ? 'working' : 'invite')}
                      </button>
                      {strip ? (
                        <button type="button" className="quiet" style={side} aria-label={t('dismiss', { name: p.displayName })} disabled={!!mark} onClick={() => void dismiss(p)}>
                          {t('remove')}
                        </button>
                      ) : (
                        <button type="button" className="quiet" style={closeIconBtn} aria-label={t('dismiss', { name: p.displayName })} title={t('dismiss', { name: p.displayName })} disabled={!!mark} onClick={() => void dismiss(p)}>
                          <span aria-hidden="true">✕</span>
                        </button>
                      )}
                    </>
                  )}
                </Person>
              );
            })}
          </ul>
          {!strip && people.length > shown!.length && (
            <button type="button" className="quiet block" onClick={() => setAll(true)}>
              {t('more', { n: people.length - shown!.length })}
            </button>
          )}
        </section>
      ) : suggError ? (
        <Notice tone="error">{suggError}</Notice>
      ) : null}
    </>
  );
}

// Kiểu đặt tại chỗ: cu-social.css đã sát trần dung lượng, và chỉ mục này dùng
const side: CSSProperties = { flex: '1 1 84px', minHeight: 44, padding: '6px 8px', gap: 6 };
/** Nút nên bấm của một hàng/thẻ: nền xanh nhạt, không phải nút đậm thứ hai của màn */
const main: CSSProperties = { ...side, background: 'var(--moss)', borderColor: 'var(--green)' };
const closeIconBtn: CSSProperties = { width: 44, height: 44, minHeight: 44, flex: '0 0 44px', padding: 0, borderRadius: '50%' };
const countPillStyle: CSSProperties = { borderRadius: 999, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)', fontSize: 12, fontWeight: 600, minWidth: 23, padding: '1px 6px', textAlign: 'center', lineHeight: 1.4 };
const requestCardStyle: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 12px', background: 'var(--ct-surface)', border: '1px solid var(--ct-line)', borderRadius: 17 };
const requestActionsStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 };
const declineBtnStyle: CSSProperties = { minHeight: 44, padding: '6px 12px', whiteSpace: 'nowrap', background: 'var(--ct-surface)', borderColor: 'var(--ct-line)', color: 'var(--ct-ink-soft)' };
const track: CSSProperties = { display: 'flex', gap: 10, minWidth: 0, margin: 0, padding: '0 0 4px', overflowX: 'auto', scrollSnapType: 'x proximity' };
const tile: CSSProperties = {
  flex: '0 0 150px', display: 'grid', gridTemplateRows: 'auto auto 1fr auto', justifyItems: 'center', alignContent: 'start', gap: 4,
  padding: '14px 10px 10px', borderRadius: 14, background: 'var(--paper)', textAlign: 'center', scrollSnapAlign: 'start'
};

/** Một người: hàng gọn [ảnh 44px][tên + lý do][nút chính][✕] (hẹp thì xuống dòng). `card` = thẻ đứng trong dải lướt ngang. */
function Person({ client, kind, id, name, note, card = false, children }: { client: SocialClient; kind: 'request' | 'suggestion'; id: string; name: string; note: string; card?: boolean; children: ReactNode }) {
  const photo = <Photo client={client} kind={kind} id={id} name={name} px={card ? 76 : 44} />;
  if (card)
    return (
      <li style={tile}>
        {photo}
        <h3 id={`p-${id}`} style={{ margin: 0, maxWidth: '100%', overflowWrap: 'anywhere', font: '800 16px/1.2 var(--display)' }}>{name}</h3>
        <p className="caption m-0" style={{ maxWidth: '100%', overflowWrap: 'anywhere' }}>{note}</p>
        <div style={{ display: 'grid', gap: 8, width: '100%', marginTop: 6, textAlign: 'center' }}>{children}</div>
      </li>
    );
  return (
    <li className="row" style={rowStyle}>
      {photo}
      <div className="profile-meta" style={{ ...metaStyle, display: 'block' }}>
        <h3 id={`p-${id}`}>{name}</h3>
        {note && <p className="m-0">{note}</p>}
      </div>
      <div style={actionGroup}>{children}</div>
    </li>
  );
}

/** Đọc một lần khi hiện: sau khi mời, máy chủ không cho đọc ảnh này nữa nên đọc lại sẽ mất ảnh đang hiện. */
function Photo({ client, kind, id, name, px }: { client: SocialClient; kind: 'request' | 'suggestion'; id: string; name: string; px: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    let url: string | null = null;
    client.rest.personPhoto({ kind, id }, stop.signal).then(
      (u) => {
        if (!stop.signal.aborted) setSrc((url = u));
        else if (u) URL.revokeObjectURL(u);
      },
      () => undefined
    );
    return () => {
      stop.abort();
      setSrc(null);
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, kind, id]);
  return <AvatarCircle cls="avatar" name={name} src={src} px={px} />;
}

/** Công tắc riêng tư cạnh chính tính năng. Gateway cũ chưa trả `suggestible` thì không hiện. */
export function SuggestMeSwitch({ client, initial, inline = false }: { client: SocialClient; initial: boolean | undefined; inline?: boolean }) {
  const t = useT();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (on === undefined) return null;
  const change = async (next: boolean) => {
    setBusy(true);
    setFailed(false);
    setOn(next);
    try {
      await client.rest.setSuggestible(next);
    } catch {
      setOn(!next);
      setFailed(true);
    }
    setBusy(false);
  };
  const control = (
    <label className="checkpref">
      <CuIcon id="lock" />
      <span>
        <b>{t('allow')}</b>
        <small>{t('allowHint')}</small>
      </span>
      <input type="checkbox" role="switch" aria-label={t('allow')} checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} />
    </label>
  );
  if (inline)
    return (
      <div className="setting-list" style={{ borderTop: '1px solid var(--line)' }}>
        {control}
        {failed && <Notice tone="error">{t('allowFailed')}</Notice>}
      </div>
    );
  return (
    <section className="card setting-paper">
      <div className="setting-list">{control}</div>
      {failed && <Notice tone="error">{t('allowFailed')}</Notice>}
    </section>
  );
}
