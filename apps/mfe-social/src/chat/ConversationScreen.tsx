import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '@vietlearning/ui';
import type { Conversation, SocialClient } from '../client/types';
import { useT } from '../i18n';
import { useConnState, useConversation } from '../state/useSocial';
import { CU_CAST } from '@vietlearning/ui/cu';
import { Gate, StatusScreen } from '../privacy/Gate';
import { iconBtn, secondaryBtn } from '../ui';
import { Composer } from './Composer';
import { ConnectionBar } from './ConnectionBar';
import { MessageBubble, PendingBubble } from './MessageBubble';
import { convName } from './ConversationList';
const Typing = lazy(() => import('../groups/extras').then((m) => ({ default: m.Typing })));
const ReadBy = lazy(() => import('../groups/extras').then((m) => ({ default: m.ReadBy })));
const BlockReport = lazy(() => import('../privacy/BlockReport').then((m) => ({ default: m.BlockReport })));
// Quản lý nhóm (+ chuỗi group.* riêng) nạp lười: chunk chat không gánh mã thêm/xóa/rời nhóm khi chỉ nhắn tin
const GroupInfo = lazy(() => import('../groups/GroupInfo').then((m) => ({ default: m.GroupInfo })));

/** Nhóm lớn hơn mức này thì không theo dõi "đang gõ" từng người (spec 5.6) */
const TYPING_MAX_GROUP = 50;

const NEAR_BOTTOM = 80;

function Conversation_({ client, cid }: { client: SocialClient; cid: string }) {
  const t = useT();
  const navigate = useNavigate();
  const conn = useConnState(client);
  const c = useConversation(client, cid);
  const [meta, setMeta] = useState<Conversation | null>(null);
  const [safety, setSafety] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [info, setInfo] = useState(false);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const seen = useRef({ n: 0, lastKey: '' });

  // tên người kia (danh sách cuộc trò chuyện là nguồn duy nhất của tên/peer)
  useEffect(() => {
    let alive = true;
    client.rest.listConversations().then(
      (r) => alive && setMeta(r.conversations.find((x) => x.id === cid) ?? null),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [client, cid]);

  const isGroup = meta?.kind === 'group';
  // tên thành viên để dựng tin hệ thống / "đang gõ" (trang đầu của danh sách thành viên là đủ cho hiển thị)
  useEffect(() => {
    if (!isGroup) return;
    let alive = true;
    client.rest.listGroupMembers(cid).then(
      (r) => alive && setNames(new Map(r.members.map((m) => [m.id, m.displayName]))),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [client, cid, isGroup]);
  const trackTyping = isGroup && (meta?.memberCount ?? 0) <= TYPING_MAX_GROUP;

  const toBottom = useCallback(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setNewBelow(false);
  }, []);

  // Tin mới: ở đáy ⇒ cuộn theo; đang đọc phía trên ⇒ KHÔNG giật màn, hiện nút "Có tin mới ↓"
  useLayoutEffect(() => {
    const last = c.messages[c.messages.length - 1];
    const key = (last?.id ?? '') + ':' + c.pending.length;
    if (key === seen.current.lastKey) return;
    const firstPaint = seen.current.n === 0;
    seen.current = { n: c.messages.length, lastKey: key };
    if (firstPaint || atBottom.current || last?.mine || c.pending.length > 0) toBottom();
    else setNewBelow(true);
  }, [c.messages, c.pending, toBottom]);

  // Đã xem: ở đáy và tab đang hiện
  useEffect(() => {
    if (c.status === 'ready' && atBottom.current && c.messages.length > 0 && document.visibilityState !== 'hidden') c.markRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.messages.length, c.status]);

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
    if (atBottom.current) setNewBelow(false);
  };

  const title = meta ? convName(meta, t('list.group')) : t('chat.title');
  if (c.status !== 'ready') return <StatusScreen title={title} state={c.status === 'loading' ? { status: 'loading' } : { status: 'error', ...c.errState }} onRetry={c.retry} back="/tin-nhan" />;

  const empty = c.messages.length === 0 && c.pending.length === 0;
  if (info && meta?.kind === 'group')
    return (
      <Suspense fallback={<StatusScreen title={title} state={{ status: 'loading' }} onRetry={c.retry} />}>
        <GroupInfo client={client} conv={meta} onClose={() => setInfo(false)} onLeft={() => navigate('/tin-nhan')} />
      </Suspense>
    );
  const lastMine = [...c.messages].reverse().find((m) => m.mine && !m.deleted);
  return (
    <div className="flex h-dvh flex-col bg-canvas font-sans text-ink">
      <header className="flex items-center gap-2 border-b border-line bg-accent-soft px-3 pb-2 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" aria-label={t('back')} className={iconBtn} onClick={() => navigate('/tin-nhan')}>
          <span aria-hidden="true">←</span>
        </button>
        <img src={isGroup ? CU_CAST.wave : CU_CAST.mai} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full border border-line bg-surface object-contain" />
        <h1 className="m-0 min-w-0 flex-1 truncate text-lg font-black text-heading">{title}</h1>
        <button type="button" aria-label={t('chat.callVoice')} className={iconBtn} onClick={() => navigate(`/goi/moi?cid=${encodeURIComponent(cid)}&video=0`)}>
          <span aria-hidden="true">📞</span>
        </button>
        <button type="button" aria-label={t('chat.callVideo')} className={iconBtn} onClick={() => navigate(`/goi/moi?cid=${encodeURIComponent(cid)}&video=1`)}>
          <span aria-hidden="true">🎥</span>
        </button>
        {isGroup && (
          <button type="button" aria-label={t('group.info')} className={iconBtn} onClick={() => setInfo(true)}>
            <span aria-hidden="true">ⓘ</span>
          </button>
        )}
        {meta?.kind === 'dm' && meta.peer && (
          <button type="button" aria-label={t('safety.menu')} aria-expanded={safety} className={iconBtn} onClick={() => setSafety((s) => !s)}>
            <span aria-hidden="true">⋯</span>
          </button>
        )}
      </header>
      <div className="px-3 pt-2">
        <ConnectionBar state={conn} />
      </div>
      {safety && meta?.peer && (
        <div className="px-3 pt-2">
          <Suspense fallback={<p role="status" className="text-ink-muted">{t('loading')}</p>}>
            <BlockReport
              client={client}
              cid={cid}
              peer={meta.peer}
              onClose={() => setSafety(false)}
              onBlocked={() => navigate('/tin-nhan')}
            />
          </Suspense>
        </div>
      )}
      <div ref={box} onScroll={onScroll} className="flex flex-1 flex-col overflow-y-auto px-3 py-3">
        {c.hasMore && (
          <button type="button" className={secondaryBtn + ' mb-2 shrink-0'} onClick={() => void c.loadOlder()}>
            {t('chat.loadOlder')}
          </button>
        )}
        {empty ? (
          <EmptyState mood="ngu" cast="mai" size={120} title={t('chat.empty')} />
        ) : (
          <ul aria-label={t('chat.msgCount')} className="m-0 flex list-none flex-col gap-2 p-0">
            {c.messages.map((m) => (
              <Fragment key={m.id}>
                <MessageBubble m={m} names={names} getAttachmentUrl={client.rest.getAttachmentUrl} onRecall={(id) => void c.recall(id).catch(() => undefined)} onRestore={(id) => void c.restore(id).catch(() => undefined)} />
                {isGroup && lastMine?.id === m.id && (
                  <li className="list-none">
                    <Suspense fallback={null}>
                      <ReadBy client={client} cid={cid} seq={m.seq} />
                    </Suspense>
                  </li>
                )}
              </Fragment>
            ))}
            {c.pending.map((p) => (
              <PendingBubble key={p.clientMsgId} p={p} onResend={c.resend} onDiscard={c.discard} />
            ))}
          </ul>
        )}
      </div>
      {newBelow && (
        <div className="flex justify-center pb-1">
          <button type="button" className="min-h-11 rounded-full bg-accent px-4 text-sm font-extrabold text-accent-ink shadow-card" onClick={toBottom}>
            {t('chat.newBelow')}
          </button>
        </div>
      )}
      {trackTyping && (
        <Suspense fallback={null}>
          <Typing client={client} cid={cid} names={names} />
        </Suspense>
      )}
      <Composer onSend={c.send} onSendMedia={c.sendMedia} />
    </div>
  );
}

/** Một cuộc trò chuyện (`/tin-nhan/:id`) — đi qua cổng tuổi/handle trước. */
export function ChatScreen({ client, conversationId }: { client: SocialClient; conversationId: string }) {
  const t = useT();
  return (
    <Gate client={client} title={t('chat.title')}>
      <Conversation_ client={client} cid={conversationId} />
    </Gate>
  );
}
