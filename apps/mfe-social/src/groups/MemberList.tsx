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

const avatarCls = 'gi-avatar';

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
      <div className="gi-pad">
        <Notice>{t('loading')}</Notice>
      </div>
    );
  }
  if (list.status === 'error') {
    return (
      <div className="gi-err">
        <Notice tone="error">{t('failed')}</Notice>
        <button type="button" className={secondaryBtn} onClick={list.load}>
          {t('retry')}
        </button>
      </div>
    );
  }

  return (
    <div className="gi-list-wrap">
      <ul aria-label={t('group.memberCount', { n: list.members.length })} className="gi-list">
        {list.members.map((m) => {
          const manageable = canRemove(myRole, m.role) || canChangeRole(myRole, m.role);
          const roleLabel = g(`group.role.${m.role}` as 'group.role.member');
          const rowInner = (
            <>
              <Avatar userId={m.id} name={m.displayName} cls={avatarCls} />
              <span className="gi-member-meta">
                <span className="gi-member-name">{m.displayName}</span>
                <span className="gi-member-role-sm">{roleLabel}</span>
              </span>
            </>
          );
          if (!manageable) {
            return (
              <li key={m.id} className="gi-member-item gi-member-static">
                {rowInner}
              </li>
            );
          }
          return (
            <li key={m.id} className="gi-member-item">
              <button type="button" className="gi-member-btn" onClick={() => onSelectMember(m)}>
                {rowInner}
                <span aria-hidden="true" className="gi-member-more">
                  ⋯
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {list.hasMore && (
        <button type="button" className="gi-more" disabled={list.busyMore} onClick={list.more}>
          <span>{g('group.more')}</span>
        </button>
      )}
    </div>
  );
}
