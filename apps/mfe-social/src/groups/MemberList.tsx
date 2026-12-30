import { useCallback, useEffect, useRef, useState } from 'react';
import type { GroupMember, SocialClient } from '../client/types';
import { Avatar } from '../avatar';
import { useT } from '../i18n';
import { useGT } from './i18n';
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

/** Nút theo vai trò của MÌNH (server vẫn kiểm lại mọi quyền; UI chỉ ẩn nút không dùng được). */
export const canRemove = (me: Role, target: Role) => (me === 'owner' ? target !== 'owner' : me === 'admin' ? target === 'member' : false);
export const canChangeRole = (me: Role, target: Role) => me === 'owner' && target !== 'owner';

const avatarCls = 'flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-sm font-extrabold text-heading';

export function MemberList({
  myRole,
  list,
  onSelectMember
}: {
  myRole: Role;
  list: ReturnType<typeof useMembers>;
  onSelectMember: (member: GroupMember) => void;
}) {
  const t = useT();
  const g = useGT();

  if (list.status === 'loading') {
    return (
      <div className="px-2 py-2">
        <Notice>{t('loading')}</Notice>
      </div>
    );
  }
  if (list.status === 'error') {
    return (
      <div className="flex flex-col gap-2 px-2 py-2">
        <Notice tone="error">{t('failed')}</Notice>
        <button type="button" className={secondaryBtn} onClick={list.load}>
          {t('retry')}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <ul aria-label={t('group.memberCount', { n: list.members.length })} className="m-0 flex list-none flex-col p-0">
        {list.members.map((m) => {
          const manageable = canRemove(myRole, m.role) || canChangeRole(myRole, m.role);
          const roleLabel = g(`group.role.${m.role}` as 'group.role.member');
          const rowInner = (
            <>
              <Avatar userId={m.id} name={m.displayName} cls={avatarCls} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold leading-snug text-ink">{m.displayName}</span>
                <span className="block truncate text-xs leading-snug text-ink-muted">{roleLabel}</span>
              </span>
            </>
          );
          if (!manageable) {
            return (
              <li key={m.id} className="flex min-h-14 items-center gap-3 border-b border-line px-2 py-2 last:border-b-0">
                {rowInner}
              </li>
            );
          }
          return (
            <li key={m.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2 text-left hover:bg-surface-2"
                onClick={() => onSelectMember(m)}
              >
                {rowInner}
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center text-lg leading-none text-ink-muted">
                  ⋯
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {list.hasMore && (
        <button
          type="button"
          className="min-h-12 w-full rounded-b-xl border-x-0 border-b-0 border-t border-line bg-transparent px-2 py-2 text-center hover:bg-surface-2"
          disabled={list.busyMore}
          onClick={list.more}
        >
          <span className="text-sm font-bold text-accent-text">{g('group.more')}</span>
        </button>
      )}
    </div>
  );
}
