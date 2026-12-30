import { lazy, Suspense, useState, type ReactNode } from 'react';
import { CU_CAST } from '@vietlearning/ui/cu';
import type { Conversation, SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { useGT } from './i18n';
import { iconBtn, input, Notice, primaryBtn, secondaryBtn } from '../ui';
import { AddMembers } from './AddMembers';
import { BottomSheet } from './BottomSheet';
import { canChangeRole, canRemove, MemberList, useMembers } from './MemberList';

const ReportForm = lazy(() => import('../privacy/BlockReport').then((m) => ({ default: m.ReportForm })));

const TITLE_MAX = 60;
/** Từ ngưỡng này Gateway tắt thông báo sẵn (người dùng bật lại được). Khớp spec 5.6. */
export const BIG_GROUP_MUTED_FROM = 200;

type SheetState =
  | null
  | { kind: 'add' }
  | { kind: 'rename' }
  | { kind: 'member'; memberId: string; confirmRemove: boolean }
  | { kind: 'report' }
  | { kind: 'leave' };

function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  userPlus: 'M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M16 11h6',
  pencil: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  bellOff: 'M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17.9 17.9 0 0 1 18 8M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.3-5M2 2l20 20',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
  logOut: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9'
} as const;

function QuickAction({
  icon,
  label,
  active,
  disabled,
  onClick
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-11 w-[84px] flex-col items-center gap-1.5 border-0 bg-transparent p-0 text-center disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={`flex h-12 w-12 items-center justify-center rounded-full border ${active ? 'border-line-strong bg-surface-2 text-accent-text' : 'border-line bg-surface text-ink'}`}
      >
        {icon}
      </span>
      <span className="max-w-full break-words text-xs font-bold leading-snug text-ink">{label}</span>
    </button>
  );
}

/**
 * Thông tin + quản lý nhóm (mở từ tiêu đề cuộc trò chuyện) theo bố cục kiểu Messenger, giữ chất Cu Tít.
 * Mọi quyền vẫn do server kiểm; giao diện chỉ ẩn nút không dùng được.
 */
export function GroupInfo({ client, conv, onClose, onLeft }: { client: SocialClient; conv: Conversation; onClose: () => void; onLeft: () => void }) {
  const t = useT();
  const g = useGT();
  const cid = conv.id;
  const myRole = conv.myRole ?? 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';
  const list = useMembers(client, cid);
  const [displayTitle, setDisplayTitle] = useState<string | null>(conv.title ?? null);
  const [memberCount, setMemberCount] = useState<number | undefined>(conv.memberCount);
  const [title, setTitle] = useState(conv.title ?? '');
  const [sheet, setSheet] = useState<SheetState>(null);
  const [successor, setSuccessor] = useState('');
  const [muted, setMuted] = useState(conv.muted);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const big = (conv.memberCount ?? 0) >= BIG_GROUP_MUTED_FROM;
  const displayCount = list.status === 'ready' && !list.hasMore ? list.members.length : (memberCount ?? list.members.length);
  const groupTitle = displayTitle ?? t('list.group');
  const trimmedName = title.trim();

  const closeSheet = () => {
    if (busy) return;
    setErr(null);
    setSheet(null);
  };

  const openRename = () => {
    setTitle(displayTitle ?? '');
    setErr(null);
    setSheet({ kind: 'rename' });
  };

  const openLeave = () => {
    setSuccessor('');
    setErr(null);
    setSheet({ kind: 'leave' });
  };

  const run = async (fn: () => Promise<void>, ok?: () => void) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      ok?.();
    } catch (e) {
      const c = errCode(e);
      setErr(c === 'not_a_member' ? t('chat.notMember') : t('invite.err.other'));
    } finally {
      setBusy(false);
    }
  };

  const heirs = list.members.filter((m) => m.role !== 'owner');
  const leaveNeedsHeir = myRole === 'owner';
  const selectedMember = sheet?.kind === 'member' ? (list.members.find((m) => m.id === sheet.memberId) ?? null) : null;

  return (
    <div
      className="cu cu-screen cu-social px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(12px+env(safe-area-inset-top))] font-sans text-ink"
      style={{ minHeight: '100dvh' }}
    >
      <div className="mx-auto flex max-w-[560px] flex-col gap-6">
        <header className="flex items-center">
          <button type="button" aria-label={t('back')} className={iconBtn} onClick={onClose}>
            <span aria-hidden="true">←</span>
          </button>
        </header>

        <section className="flex flex-col items-center gap-2 text-center">
          <span
            aria-hidden="true"
            className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-surface-2"
          >
            <img src={CU_CAST.wave} alt="" width={96} height={96} className="h-full w-full object-contain" />
          </span>
          <h1
            className="m-0 max-w-full break-words font-display font-extrabold text-heading"
            style={{ fontSize: 'clamp(22px, 6vw, 28px)', lineHeight: 1.2 }}
          >
            {groupTitle}
          </h1>
          <p className="m-0 text-sm text-ink-muted">{t('group.memberCount', { n: displayCount })}</p>
        </section>

        <section className="flex flex-col items-center gap-3">
          <div className="flex flex-wrap items-start justify-center gap-x-4 gap-y-3">
            {canManage && (
              <>
                <QuickAction
                  icon={<Glyph d={ICONS.userPlus} />}
                  label={g('group.add')}
                  onClick={() => {
                    setErr(null);
                    setSheet({ kind: 'add' });
                  }}
                />
                <QuickAction
                  icon={<Glyph d={ICONS.pencil} />}
                  label={g('group.rename')}
                  onClick={openRename}
                />
              </>
            )}
            <QuickAction
              icon={<Glyph d={muted ? ICONS.bellOff : ICONS.bell} />}
              label={muted ? g('group.muteOff') : g('group.muteOn')}
              active={muted}
              disabled={busy}
              onClick={() =>
                void run(
                  () => client.rest.muteConversation(cid, muted ? null : new Date(Date.now() + 100 * 365 * 24 * 3600 * 1000).toISOString()),
                  () => setMuted((m) => !m)
                )
              }
            />
          </div>
          {big && muted && (
            <p role="status" className="m-0 max-w-[40ch] text-center text-xs leading-relaxed text-ink-muted">
              {g('group.mutedBig')}
            </p>
          )}
        </section>

        {err && !sheet && <Notice tone="error">{err}</Notice>}

        <section className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-xs font-extrabold uppercase tracking-wider text-ink-muted">
            {g('group.members')}
          </h2>
          <div className="rounded-[20px] border border-line bg-surface px-2 py-1">
            <MemberList
              myRole={myRole}
              list={list}
              onSelectMember={(m) => {
                setErr(null);
                setSheet({ kind: 'member', memberId: m.id, confirmRemove: false });
              }}
            />
          </div>
        </section>

        <section className="rounded-[20px] border border-line bg-surface px-2 py-1">
          <button
            type="button"
            className="flex min-h-12 w-full items-center gap-3 rounded-none border-x-0 border-b border-t-0 border-line bg-transparent px-2 py-2.5 text-left hover:bg-surface-2"
            onClick={() => {
              setErr(null);
              setSheet({ kind: 'report' });
            }}
          >
            <span aria-hidden="true" className="flex shrink-0 text-ink-soft">
              <Glyph d={ICONS.flag} />
            </span>
            <span className="min-w-0 flex-1 break-words text-[15px] font-bold text-ink">{t('safety.reportGroup')}</span>
          </button>
          <button
            type="button"
            className="flex min-h-12 w-full items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2.5 text-left hover:bg-danger-soft"
            onClick={openLeave}
          >
            <span aria-hidden="true" className="flex shrink-0 text-danger">
              <Glyph d={ICONS.logOut} />
            </span>
            <span className="min-w-0 flex-1 break-words text-[15px] font-bold text-danger">{g('group.leave')}</span>
          </button>
        </section>
      </div>

      {sheet?.kind === 'add' && (
        <BottomSheet label={g('group.add')} title={g('group.add')} onClose={closeSheet}>
          <AddMembers
            client={client}
            cid={cid}
            onCancel={closeSheet}
            onDone={(addedCount) => {
              setErr(null);
              setSheet(null);
              if (list.hasMore) {
                setMemberCount((n) => (n !== undefined ? n + addedCount : undefined));
              }
              list.load();
            }}
          />
        </BottomSheet>
      )}

      {sheet?.kind === 'rename' && (
        <BottomSheet label={g('group.rename')} title={g('group.rename')} onClose={closeSheet}>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (trimmedName.length < 1) return;
              void run(
                () => client.rest.setGroupTitle(cid, trimmedName),
                () => {
                  setDisplayTitle(trimmedName);
                  setSheet(null);
                }
              );
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-bold text-ink">{g('group.name')}</span>
              <input className={input} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
            </label>
            {err && <Notice tone="error">{err}</Notice>}
            <button type="submit" className={primaryBtn} disabled={busy || trimmedName.length < 1}>
              {g('group.saveName')}
            </button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={closeSheet}>
              {t('safety.cancel')}
            </button>
          </form>
        </BottomSheet>
      )}

      {sheet?.kind === 'member' && selectedMember && (
        <BottomSheet label={selectedMember.displayName} title={selectedMember.displayName} onClose={closeSheet}>
          <div className="flex flex-col gap-3">
            <p className="m-0 text-center text-xs text-ink-muted">
              {g(`group.role.${selectedMember.role}` as 'group.role.member')}
            </p>
            {err && <Notice tone="error">{err}</Notice>}
            {sheet.confirmRemove ? (
              <div role="group" aria-label={g('group.removeAsk', { name: selectedMember.displayName })} className="flex flex-col gap-3">
                <p className="m-0 text-center text-[15px] font-bold text-ink">
                  {g('group.removeAsk', { name: selectedMember.displayName })}
                </p>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-[14px] border-0 bg-danger px-4 py-2 disabled:opacity-50"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => client.rest.removeGroupMember(cid, selectedMember.id),
                      () => {
                        list.drop(selectedMember.id);
                        if (list.hasMore) {
                          setMemberCount((n) => (n !== undefined ? Math.max(0, n - 1) : undefined));
                        }
                        setSheet(null);
                      }
                    )
                  }
                >
                  <span className="text-[15px] font-extrabold text-accent-ink">{g('group.removeYes')}</span>
                </button>
                <button type="button" className={secondaryBtn} disabled={busy} onClick={closeSheet}>
                  {t('safety.cancel')}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {canChangeRole(myRole, selectedMember.role) && (
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2.5 text-left hover:bg-surface-2 disabled:opacity-50"
                    disabled={busy}
                    onClick={() => {
                      const nextRole = selectedMember.role === 'admin' ? 'member' : 'admin';
                      void run(
                        () => client.rest.setGroupRole(cid, selectedMember.id, nextRole),
                        () => {
                          list.setRole(selectedMember.id, nextRole);
                          setSheet(null);
                        }
                      );
                    }}
                  >
                    <span aria-hidden="true" className="flex shrink-0 text-ink-soft">
                      <Glyph d={ICONS.shield} />
                    </span>
                    <span className="min-w-0 flex-1 break-words text-[15px] font-bold text-ink">
                      {g(selectedMember.role === 'admin' ? 'group.unmakeAdmin' : 'group.makeAdmin', { name: selectedMember.displayName })}
                    </span>
                  </button>
                )}
                {canRemove(myRole, selectedMember.role) && (
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2.5 text-left hover:bg-danger-soft disabled:opacity-50"
                    disabled={busy}
                    onClick={() => {
                      setErr(null);
                      setSheet({ kind: 'member', memberId: selectedMember.id, confirmRemove: true });
                    }}
                  >
                    <span aria-hidden="true" className="flex shrink-0 text-danger">
                      <Glyph d={ICONS.trash} />
                    </span>
                    <span className="min-w-0 flex-1 break-words text-[15px] font-bold text-danger">
                      {g('group.remove', { name: selectedMember.displayName })}
                    </span>
                  </button>
                )}
                <div className="pt-2">
                  <button type="button" className={secondaryBtn} disabled={busy} onClick={closeSheet}>
                    {t('safety.cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </BottomSheet>
      )}

      {sheet?.kind === 'report' && (
        <BottomSheet label={t('safety.reportGroup')} title={t('safety.reportGroup')} tone="canvas" onClose={closeSheet}>
          <Suspense fallback={<Notice>{t('loading')}</Notice>}>
            <ReportForm
              client={client}
              target={{
                type: 'group',
                conversationId: cid,
                name: groupTitle,
                members: list.members.map((m) => ({ id: m.id, displayName: m.displayName }))
              }}
              onClose={closeSheet}
            />
          </Suspense>
        </BottomSheet>
      )}

      {sheet?.kind === 'leave' && (
        <BottomSheet label={g('group.leave')} title={g('group.leave')} onClose={closeSheet}>
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm text-ink-soft">{leaveNeedsHeir ? g('group.successorAsk') : g('group.leaveAsk')}</p>
            {leaveNeedsHeir && (
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-bold text-ink">{g('group.successor')}</span>
                <select className={input} value={successor} onChange={(e) => setSuccessor(e.target.value)}>
                  <option value="">{g('group.successorPick')}</option>
                  {heirs.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {err && <Notice tone="error">{err}</Notice>}
            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-center rounded-[14px] border-0 bg-danger px-4 py-2 disabled:opacity-50"
              disabled={busy || (leaveNeedsHeir && !successor)}
              onClick={() => void run(() => client.rest.leaveGroup(cid, leaveNeedsHeir ? successor : undefined), onLeft)}
            >
              <span className="text-[15px] font-extrabold text-accent-ink">{g('group.leaveYes')}</span>
            </button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={closeSheet}>
              {t('safety.cancel')}
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
