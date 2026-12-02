import { useCallback, useEffect, useRef, useState } from 'react';
import type { GroupMember, SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { Notice, secondaryBtn } from '../ui';

type Role = 'owner' | 'admin' | 'member';

/** Danh sách thành viên theo trang (cursor): nhóm lớn không tải hết một lần. */
export function useMembers(client: SocialClient, cid: string) {
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busyMore, setBusyMore] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const load = useCallback(() => {
    setStatus('loading');
    client.rest.listGroupMembers(cid).then(
      (r) => {
        if (!alive.current) return;
        setMembers(r.members);
        setNext(r.nextCursor);
        setStatus('ready');
      },
      () => alive.current && setStatus('error')
    );
  }, [client, cid]);
  useEffect(load, [load]);
  const more = useCallback(() => {
    if (!next) return;
    setBusyMore(true);
    client.rest.listGroupMembers(cid, next).then(
      (r) => {
        if (!alive.current) return;
        setMembers((cur) => [...cur, ...r.members.filter((m) => !cur.some((x) => x.id === m.id))]);
        setNext(r.nextCursor);
        setBusyMore(false);
      },
      () => alive.current && setBusyMore(false)
    );
  }, [client, cid, next]);
  const drop = useCallback((id: string) => setMembers((cur) => cur.filter((m) => m.id !== id)), []);
  const setRole = useCallback((id: string, role: Role) => setMembers((cur) => cur.map((m) => (m.id === id ? { ...m, role } : m))), []);
  return { members, hasMore: next !== null, busyMore, status, load, more, drop, setRole };
}

const chip = 'min-h-11 rounded-xl border border-line-strong px-3 text-sm font-bold text-accent-text';

/** Nút theo vai trò của MÌNH (server vẫn kiểm lại mọi quyền; UI chỉ ẩn nút không dùng được). */
export const canRemove = (me: Role, target: Role) => (me === 'owner' ? target !== 'owner' : me === 'admin' ? target === 'member' : false);
export const canChangeRole = (me: Role, target: Role) => me === 'owner' && target !== 'owner';

export function MemberList({ client, cid, myRole, list }: { client: SocialClient; cid: string; myRole: Role; list: ReturnType<typeof useMembers> }) {
  const t = useT();
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const fail = (e: unknown) => {
    const c = errCode(e);
    setErr(c === 'not_a_member' ? t('group.err.not_a_member') : c === 'forbidden' ? t('group.err.forbidden') : t('group.err.other'));
  };
  const remove = async (m: GroupMember) => {
    setBusy(m.id);
    setErr(null);
    try {
      await client.rest.removeGroupMember(cid, m.id);
      list.drop(m.id);
      setAsking(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const role = async (m: GroupMember, to: 'admin' | 'member') => {
    setBusy(m.id);
    setErr(null);
    try {
      await client.rest.setGroupRole(cid, m.id, to);
      list.setRole(m.id, to);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  if (list.status === 'loading') return <Notice>{t('loading')}</Notice>;
  if (list.status === 'error')
    return (
      <div className="flex flex-col gap-2">
        <Notice tone="error">{t('failed')}</Notice>
        <button type="button" className={secondaryBtn} onClick={list.load}>
          {t('retry')}
        </button>
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      {err && <Notice tone="error">{err}</Notice>}
      <ul aria-label={t('group.members', { n: list.members.length })} className="m-0 flex max-h-[50dvh] list-none flex-col overflow-y-auto p-0">
        {list.members.map((m) => (
          <li key={m.id} className="flex flex-col gap-2 border-b border-line py-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-bold">{m.displayName}</span>
              <span className="shrink-0 text-sm text-ink-muted">{t(`group.role.${m.role}` as 'group.role.member')}</span>
            </div>
            {(canRemove(myRole, m.role) || canChangeRole(myRole, m.role)) && asking !== m.id && (
              <div className="flex flex-wrap gap-2">
                {canChangeRole(myRole, m.role) && (
                  <button
                    type="button"
                    className={chip}
                    disabled={busy === m.id}
                    aria-label={t(m.role === 'admin' ? 'group.unmakeAdmin' : 'group.makeAdmin', { name: m.displayName })}
                    onClick={() => void role(m, m.role === 'admin' ? 'member' : 'admin')}
                  >
                    {m.role === 'admin' ? t('group.role.member') : t('group.role.admin')}
                  </button>
                )}
                {canRemove(myRole, m.role) && (
                  <button type="button" className={chip} disabled={busy === m.id} aria-label={t('group.remove', { name: m.displayName })} onClick={() => setAsking(m.id)}>
                    {t('group.removeShort')}
                  </button>
                )}
              </div>
            )}
            {asking === m.id && (
              <div role="group" aria-label={t('group.removeAsk', { name: m.displayName })} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3">
                <p className="m-0 text-sm font-bold">{t('group.removeAsk', { name: m.displayName })}</p>
                <div className="flex gap-2">
                  <button type="button" className={chip + ' bg-accent text-accent-ink'} disabled={busy === m.id} onClick={() => void remove(m)}>
                    {t('group.removeYes')}
                  </button>
                  <button type="button" className={chip} onClick={() => setAsking(null)}>
                    {t('group.cancel')}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.hasMore && (
        <button type="button" className={secondaryBtn} disabled={list.busyMore} onClick={list.more}>
          {t('group.more')}
        </button>
      )}
    </div>
  );
}
