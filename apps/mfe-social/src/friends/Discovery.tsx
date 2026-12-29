import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AvatarCircle } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import type { FriendRequest } from '@vietlearning/contracts/api';
import type { FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import type { SocialClient, SocialMe } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { Notice } from '../ui';
import { useT } from './discoveryI18n';

/**
 * Danh sách bạn vừa đổi. Bên phát ghi tên mình vào `detail` để không tự tải lại (hàng "Đã là bạn" còn đứng đó).
 * mfe-learner/src/friends/FriendsPanel.tsx phát và nghe cùng sự kiện, GIỮ TRÙNG TÊN.
 */
export const FRIENDS_CHANGED_EVENT = 'becutit:friends-changed';
export const friendsChanged = (from: object | string) => window.dispatchEvent(new CustomEvent(FRIENDS_CHANGED_EVENT, { detail: from }));

/** Hai lý do tuổi là của Gateway cũ, không còn chặn (Gate.tsx hiểu y vậy) */
const READY = new Set<SocialMe['ineligible']>([null, 'minor', 'age_unknown']);
const FIRST = 3;
type Mark = 'busy' | 'invited' | 'accepted';

/**
 * Lời mời đến + Gợi ý kết bạn, mỗi người một hàng, một lần bấm. Màn Thêm bạn hiện cả hai. Tab Bạn bè hiện riêng từng
 * mục (`only`): lời mời ở trên, gợi ý sau danh sách bạn; ở đó lỗi hay không có gì thì ẩn vì tab còn nội dung khác.
 */
export function FriendDiscovery({ client, only }: { client: SocialClient; only?: 'requests' | 'suggestions' }) {
  const t = useT();
  const [requests, setRequests] = useState<FriendRequest[] | null>(null);
  const [people, setPeople] = useState<FriendSuggestion[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(new Set<string>());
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
    const load = () => {
      if (!alive) return;
      if (only !== 'suggestions')
        client.rest.listFriendRequests().then(
          (r) => alive && (setMarks({}), setRequests(r.requests)),
          () => alive && setFailed(true)
        );
      // Gateway cũ chưa có, hoặc chủ app tắt: im lặng, màn vẫn dùng được
      if (only !== 'requests')
        client.rest.listFriendSuggestions().then(
          (r) => alive && setPeople(r.suggestions),
          () => undefined
        );
    };
    // Tab Bạn bè mở được cả khi còn là khách hay chưa đặt tên bạn bè: hỏi điều kiện trước, đừng gọi rồi nhận lỗi.
    // Màn Thêm bạn đã qua Gate nên gọi thẳng.
    if (!only) load();
    else client.rest.me().then((me) => READY.has(me.ineligible) && load(), () => undefined);
    return () => {
      alive = false;
    };
  }, [client, attempt, only]);

  /** Khóa riêng từng hàng: chạm hai lần chỉ gửi một, còn hàng khác vẫn bấm được */
  const act = async (id: string, work: () => Promise<void>) => {
    if (running.current.has(id)) return;
    running.current.add(id);
    setMarks((m) => ({ ...m, [id]: 'busy' }));
    setError('');
    try {
      await work();
    } catch (e) {
      const code = errCode(e);
      setMarks(({ [id]: _drop, ...rest }) => rest);
      if (code === 'suggestion_gone' || code === 'request_not_found') {
        setPeople((l) => l.filter((p) => p.id !== id));
        setRequests((l) => l && l.filter((r) => r.id !== id));
        setError(t('err.gone'));
      } else setError(t(code === 'request_limit' ? 'err.request_limit' : isOffline(e) ? 'err.offline' : 'err.other'));
    }
    running.current.delete(id);
  };
  const done = (id: string, mark: Mark) => setMarks((m) => ({ ...m, [id]: mark }));

  const answer = (r: FriendRequest, accept: boolean) =>
    act(r.id, async () => {
      await client.rest.respondFriendRequest(r.id, accept);
      if (!accept) return setRequests((l) => l && l.filter((x) => x.id !== r.id));
      done(r.id, 'accepted');
      changed();
    });
  const invite = (p: FriendSuggestion) =>
    act(p.id, async () => {
      const { status } = await client.rest.inviteSuggestion(p.id);
      done(p.id, status === 'accepted' ? 'accepted' : 'invited');
      if (status === 'accepted') changed();
    });
  const dismiss = (p: FriendSuggestion) =>
    act(p.id, async () => {
      await client.rest.dismissSuggestion(p.id);
      setPeople((l) => l.filter((x) => x.id !== p.id));
    });

  const why = (p: FriendSuggestion) =>
    [p.mutualFriends > 0 && (p.mutualFriends === 1 ? t('mutualOne') : t('mutual', { n: p.mutualFriends })), p.sharedGroup && t('group', { title: p.sharedGroup })].filter(Boolean).join(' · ');
  const shown = all ? people : people.slice(0, FIRST);

  return (
    <>
      {failed && !only && (
        <div className="card stack">
          <Notice tone="error">{t('failed')}</Notice>
          <button type="button" className="quiet block" onClick={() => setAttempt((n) => n + 1)}>
            {t('retry')}
          </button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {!only && !failed && requests?.length === 0 && <p className="note">{t('none')}</p>}
      {!!requests?.length && (
        <section className="card friend-list" aria-labelledby="friend-requests-title">
          <h2 id="friend-requests-title" className="m-0">{t('requests')}</h2>
          <ul className="rows m-0 list-none p-0">
            {requests.map((r) => (
              <Person key={r.id} id={r.id} name={r.from.displayName} note={t('wants')} wide>
                {marks[r.id] === 'accepted' ? (
                  <span role="status" className="caption">{t('accepted')}</span>
                ) : (
                  <>
                    <button type="button" className="quiet" aria-describedby={`p-${r.id}`} disabled={marks[r.id] === 'busy'} onClick={() => void answer(r, true)}>
                      {t('accept')}
                    </button>
                    <button type="button" className="quiet" aria-describedby={`p-${r.id}`} disabled={marks[r.id] === 'busy'} onClick={() => void answer(r, false)}>
                      {t('decline')}
                    </button>
                  </>
                )}
              </Person>
            ))}
          </ul>
        </section>
      )}
      {people.length > 0 && (
        <section className="card friend-list" aria-labelledby="friend-suggestions-title">
          <h2 id="friend-suggestions-title" className="m-0">{t('suggestions')}</h2>
          <ul className="rows m-0 list-none p-0">
            {shown.map((p) => (
              <Person key={p.id} id={p.id} name={p.displayName} note={why(p)}>
                {marks[p.id] && marks[p.id] !== 'busy' ? (
                  <span role="status" className="caption">{t(marks[p.id] === 'accepted' ? 'accepted' : 'invited')}</span>
                ) : (
                  <>
                    <button type="button" className="quiet" style={{ gap: 6 }} aria-describedby={`p-${p.id}`} disabled={marks[p.id] === 'busy'} onClick={() => void invite(p)}>
                      <CuIcon id="people" />
                      {marks[p.id] === 'busy' ? t('working') : t('invite')}
                    </button>
                    <button type="button" className="quiet icon-btn" aria-label={t('dismiss', { name: p.displayName })} disabled={marks[p.id] === 'busy'} onClick={() => void dismiss(p)}>
                      <span aria-hidden="true">✕</span>
                    </button>
                  </>
                )}
              </Person>
            ))}
          </ul>
          {people.length > shown.length && (
            <button type="button" className="quiet block" onClick={() => setAll(true)}>
              {t('more', { n: people.length - shown.length })}
            </button>
          )}
        </section>
      )}
    </>
  );
}

/** `wide`: hàng có hai nút chữ, máy hẹp thì nút xuống dòng dưới thay vì bóp tên người */
function Person({ id, name, note, wide = false, children }: { id: string; name: string; note: string; wide?: boolean; children: ReactNode }) {
  return (
    <li className="row" style={{ flexWrap: wide ? 'wrap' : 'nowrap' }}>
      <div className="profile-meta" style={{ flex: wide ? '1 1 160px' : 1 }}>
        <AvatarCircle cls="avatar" name={name} />
        <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <h3 id={`p-${id}`}>{name}</h3>
          <p>{note}</p>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8, flex: '0 1 auto', marginLeft: 'auto' }}>{children}</div>
    </li>
  );
}

/** Công tắc riêng tư cạnh chính tính năng. Gateway cũ chưa trả `suggestible` thì không hiện. */
export function SuggestMeSwitch({ client, initial }: { client: SocialClient; initial: boolean | undefined }) {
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
  return (
    <section className="card setting-paper">
      <div className="setting-list">
        <label className="checkpref">
          <CuIcon id="lock" />
          <span>
            <b>{t('allow')}</b>
            <small>{t('allowHint')}</small>
          </span>
          <input type="checkbox" role="switch" aria-label={t('allow')} checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} />
        </label>
      </div>
      {failed && <Notice tone="error">{t('allowFailed')}</Notice>}
    </section>
  );
}
