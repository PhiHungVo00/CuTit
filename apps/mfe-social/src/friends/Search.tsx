import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { AvatarCircle } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import type { FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import type { SocialClient } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { Notice } from '../ui';
import { friendsChanged } from './Discovery';
import { useT } from './searchI18n';

type T = ReturnType<typeof useT>;
type RowState = {
  relation: FriendSearchResult['relation'] | 'accepted';
  refId: string | null;
  busy?: boolean;
};

/** Giống cách viết ở Discovery.tsx: nêu tên bạn chung để nhận ra ngay. */
function why(t: T, p: Pick<FriendSearchResult, 'mutualFriends' | 'mutualNames' | 'sharedGroup'>): string {
  const n = p.mutualFriends ?? 0;
  const [a, b] = p.mutualNames ?? [];
  const mutual = !n ? '' : !a ? t(n === 1 ? 'mutualOne' : 'mutual', { n }) : n === 1 ? t('mutualName', { a }) : n === 2 && b ? t('mutualTwo', { a, b }) : t('mutualMore', { a, n: n - 1 });
  return [mutual, p.sharedGroup && t('group', { title: p.sharedGroup })].filter(Boolean).join(' · ');
}

const rowStyle: CSSProperties = { flexWrap: 'wrap', alignItems: 'center', gap: 10 };
const metaStyle: CSSProperties = { flex: '1 1 120px', minWidth: 0, overflowWrap: 'anywhere' };
const actionGroup: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, flex: '0 0 auto', marginLeft: 'auto' };
const primaryRowBtn: CSSProperties = { minHeight: 44, padding: '6px 12px', background: 'var(--moss)', borderColor: 'var(--green)', whiteSpace: 'nowrap' };
const closeIconBtn: CSSProperties = { width: 44, height: 44, minHeight: 44, flex: '0 0 44px', padding: 0, borderRadius: '50%' };

/** Danh sách kết quả tìm bạn (nạp lười cùng công tắc để giữ nhẹ chunk Thêm bạn). */
export function SearchResults({ client, query, results, chat }: { client: SocialClient; query: string; results: FriendSearchResult[]; chat: boolean }) {
  const t = useT();
  const [overrides, setOverrides] = useState<Record<string, RowState>>({});
  const [error, setError] = useState('');
  const running = useRef(new Set<string>());
  const batch = useRef(0);
  const currentQuery = useRef(query);
  currentQuery.current = query;

  useEffect(() => {
    batch.current += 1;
    setOverrides({});
    setError('');
  }, [results, query]);

  const act = async (p: FriendSearchResult, work: () => Promise<RowState>) => {
    if (running.current.has(p.id)) return;
    running.current.add(p.id);
    const myBatch = batch.current;
    const before = overrides[p.id];
    const base: RowState = before ?? { relation: p.relation, refId: p.refId };
    const put = (next: RowState | undefined) => {
      if (myBatch !== batch.current) return;
      setOverrides((prev) => {
        if (next) return { ...prev, [p.id]: next };
        const rest = { ...prev };
        delete rest[p.id];
        return rest;
      });
    };
    put({ ...base, busy: true });
    setError('');
    try {
      put(await work());
    } catch (e) {
      put(before);
      if (myBatch === batch.current) {
        const code = errCode(e);
        if (code === 'search_result_gone' || code === 'request_not_found') setError(t('err.gone'));
        else setError(t(code === 'request_limit' ? 'err.request_limit' : isOffline(e) ? 'err.offline' : 'err.other'));
      }
    } finally {
      running.current.delete(p.id);
    }
  };

  const invite = (p: FriendSearchResult) =>
    act(p, async () => {
      const { status, requestId } = await client.rest.inviteFound(p.id, currentQuery.current);
      if (status === 'accepted') {
        friendsChanged('find');
        return { relation: 'accepted', refId: null };
      }
      return { relation: 'sent', refId: requestId ?? null };
    });
  const cancel = (p: FriendSearchResult, refId: string) =>
    act(p, async () => {
      await client.rest.cancelFriendRequest(refId);
      return { relation: 'none', refId: null };
    });
  const accept = (p: FriendSearchResult, refId: string) =>
    act(p, async () => {
      const friendshipId = await client.rest.respondFriendRequest(refId, true);
      friendsChanged('find');
      return { relation: 'accepted', refId: friendshipId ?? null };
    });

  if (results.length === 0) return <p className="note m-0">{t('empty')}</p>;

  return (
    <div className="stack">
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="rows m-0 list-none p-0">
        {results.map((p) => {
          const state = overrides[p.id] ?? { relation: p.relation, refId: p.refId };
          const note = why(t, p);
          return (
            <li key={p.id} className="row" style={rowStyle}>
              <AvatarCircle cls="avatar" name={p.displayName} src={null} px={44} />
              <div className="profile-meta" style={{ ...metaStyle, display: 'block' }}>
                <h3 id={`s-${p.id}`}>{p.displayName}</h3>
                {note && <p className="m-0">{note}</p>}
              </div>
              <div style={actionGroup}>
                {state.relation === 'none' && (
                  <button type="button" className="quiet" style={primaryRowBtn} aria-describedby={`s-${p.id}`} disabled={state.busy} onClick={() => void invite(p)}>
                    {t(state.busy ? 'working' : 'add')}
                  </button>
                )}
                {state.relation === 'friend' && (
                  <>
                    <span className="caption">{t('friend')}</span>
                    {chat && state.refId && (
                      <Link to={`/tin-nhan/ban-be/${state.refId}`} className="quiet" style={primaryRowBtn}>
                        {t('message')}
                      </Link>
                    )}
                  </>
                )}
                {state.relation === 'sent' && (
                  <>
                    <span role="status" className="caption">{t('sent')}</span>
                    {state.refId && (
                      <button type="button" className="quiet" style={closeIconBtn} aria-label={t('cancel')} title={t('cancel')} aria-describedby={`s-${p.id}`} disabled={state.busy} onClick={() => void cancel(p, state.refId!)}>
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                  </>
                )}
                {state.relation === 'accepted' && (
                  <>
                    <span role="status" className="caption">{t('accepted')}</span>
                    {chat && state.refId && (
                      <Link to={`/tin-nhan/ban-be/${state.refId}`} className="quiet" style={primaryRowBtn}>
                        {t('message')}
                      </Link>
                    )}
                  </>
                )}
                {state.relation === 'received' && state.refId && (
                  <button type="button" className="quiet" style={primaryRowBtn} aria-describedby={`s-${p.id}`} disabled={state.busy} onClick={() => void accept(p, state.refId!)}>
                    {t(state.busy ? 'working' : 'accept')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Công tắc cho người khác tìm mình theo tên hiển thị. Đọc khi mở; lỗi đọc thì ẩn; lỗi lưu thì trả lại và báo. */
export function FindableByNameSwitch({ client, inline = false, onAvailable }: { client: SocialClient; inline?: boolean; onAvailable?: (available: boolean) => void }) {
  const t = useT();
  const [on, setOn] = useState<boolean | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const notify = useRef(onAvailable);
  notify.current = onAvailable;

  useEffect(() => {
    let alive = true;
    client.rest.getSearchSetting().then(
      (r) => {
        if (!alive) return;
        setOn(r.findableByName);
        notify.current?.(true);
      },
      () => {
        if (!alive) return;
        setOn(undefined);
        notify.current?.(false);
      }
    );
    return () => {
      alive = false;
    };
  }, [client]);

  if (on === undefined) return null;

  const change = async (next: boolean) => {
    setBusy(true);
    setFailed(false);
    setOn(next);
    try {
      await client.rest.setFindableByName(next);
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
        <b>{t('findable')}</b>
        <small>{t('findableHint')}</small>
      </span>
      <input type="checkbox" role="switch" aria-label={t('findable')} checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} />
    </label>
  );

  if (inline)
    return (
      <div className="setting-list" style={{ borderTop: '1px solid var(--line)' }}>
        {control}
        {failed && <Notice tone="error">{t('findableFailed')}</Notice>}
      </div>
    );

  return (
    <section className="card setting-paper">
      <div className="setting-list">{control}</div>
      {failed && <Notice tone="error">{t('findableFailed')}</Notice>}
    </section>
  );
}
