import { lazy, Suspense, useState } from 'react';
import type { Conversation, SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { useGT } from './i18n';
import { card, iconBtn, input, Notice, primaryBtn, secondaryBtn } from '../ui';
import { AddMembers } from './AddMembers';
import { MemberList, useMembers } from './MemberList';

const ReportForm = lazy(() => import('../privacy/BlockReport').then((m) => ({ default: m.ReportForm })));

const TITLE_MAX = 60;
/** Từ ngưỡng này Gateway tắt thông báo sẵn (người dùng bật lại được). Khớp spec 5.6. */
export const BIG_GROUP_MUTED_FROM = 200;

/**
 * Thông tin + quản lý nhóm (mở từ tiêu đề cuộc trò chuyện). Nút hiện theo vai trò của mình; mọi quyền vẫn do server kiểm.
 */
export function GroupInfo({ client, conv, onClose, onLeft }: { client: SocialClient; conv: Conversation; onClose: () => void; onLeft: () => void }) {
  const t = useT();
  const g = useGT();
  const cid = conv.id;
  const myRole = conv.myRole ?? 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';
  const list = useMembers(client, cid);
  const [title, setTitle] = useState(conv.title ?? '');
  const [renaming, setRenaming] = useState(false);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [successor, setSuccessor] = useState('');
  const [muted, setMuted] = useState(conv.muted);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const big = (conv.memberCount ?? 0) >= BIG_GROUP_MUTED_FROM;
  const name = title.trim();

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

  return (
    <div className="min-h-dvh bg-canvas px-4 pb-8 pt-[calc(16px+env(safe-area-inset-top))] font-sans text-ink">
      <div className="mx-auto flex max-w-[560px] flex-col gap-4">
        <header className="flex items-center gap-2 border-b-2 border-line pb-4">
          <button type="button" aria-label={t('back')} className={iconBtn} onClick={onClose}>
            <span aria-hidden="true">←</span>
          </button>
          <h1 className="m-0 min-w-0 flex-1 truncate text-lg font-black text-heading">{conv.title ?? t('list.group')}</h1>
        </header>
        {err && <Notice tone="error">{err}</Notice>}

        {canManage && (
          <section className={card}>
            {renaming ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (name.length < 1) return;
                  void run(() => client.rest.setGroupTitle(cid, name), () => setRenaming(false));
                }}
              >
                <label className="flex flex-col gap-1 font-bold">
                  {g('group.name')}
                  <input className={input} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <button type="submit" className={primaryBtn} disabled={busy || name.length < 1}>
                  {g('group.saveName')}
                </button>
              </form>
            ) : (
              <button type="button" className={secondaryBtn} onClick={() => setRenaming(true)}>
                {g('group.rename')}
              </button>
            )}
          </section>
        )}

        <section className={card}>
          <h2 className="m-0 text-lg font-black">{t('group.memberCount', { n: conv.memberCount ?? list.members.length })}</h2>
          {canManage &&
            (adding ? (
              <AddMembers
                client={client}
                cid={cid}
                onCancel={() => setAdding(false)}
                onDone={() => {
                  setAdding(false);
                  list.load();
                }}
              />
            ) : (
              <button type="button" className={secondaryBtn} onClick={() => setAdding(true)}>
                {g('group.add')}
              </button>
            ))}
          <MemberList client={client} cid={cid} myRole={myRole} list={list} />
        </section>

        <section className={card}>
          {big && muted && <Notice>{g('group.mutedBig')}</Notice>}
          <button
            type="button"
            className={secondaryBtn}
            disabled={busy}
            onClick={() =>
              void run(
                () => client.rest.muteConversation(cid, muted ? null : new Date(Date.now() + 100 * 365 * 24 * 3600 * 1000).toISOString()),
                () => setMuted((m) => !m)
              )
            }
          >
            {muted ? g('group.muteOff') : g('group.muteOn')}
          </button>
        </section>

        <section className={card}>
          {leaving ? (
            <div role="group" aria-label={g('group.leave')} className="flex flex-col gap-2">
              <p className="m-0 font-bold">{leaveNeedsHeir ? g('group.successorAsk') : g('group.leaveAsk')}</p>
              {leaveNeedsHeir && (
                <label className="flex flex-col gap-1 font-bold">
                  {g('group.successor')}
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
              <button
                type="button"
                className={primaryBtn}
                disabled={busy || (leaveNeedsHeir && !successor)}
                onClick={() => void run(() => client.rest.leaveGroup(cid, leaveNeedsHeir ? successor : undefined), onLeft)}
              >
                {g('group.leaveYes')}
              </button>
              <button type="button" className={secondaryBtn} onClick={() => setLeaving(false)}>
                {t('safety.cancel')}
              </button>
            </div>
          ) : (
            <button type="button" className={secondaryBtn} onClick={() => setLeaving(true)}>
              {g('group.leave')}
            </button>
          )}
        </section>

        {reporting ? (
          <Suspense fallback={<Notice>{t('loading')}</Notice>}>
            <ReportForm
              client={client}
              target={{
                type: 'group',
                conversationId: cid,
                name: conv.title ?? t('list.group'),
                members: list.members.map((m) => ({ id: m.id, displayName: m.displayName }))
              }}
              onClose={() => setReporting(false)}
            />
          </Suspense>
        ) : (
          <section className={card}>
            <button type="button" className={secondaryBtn} onClick={() => setReporting(true)}>
              {t('safety.reportGroup')}
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
