import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { Avatar } from '../avatar';
import type { Conversation, SocialClient } from '../client/types';
import { useT } from '../i18n';
import { useConversation } from '../state/useConversation';
import { useConnState } from '../state/useSocial';
import { Gate, StatusScreen } from '../privacy/Gate';
import { iconBtn, secondaryBtn } from '../ui';
import '@vietlearning/ui/cu-social.css';
import { BackIcon, InfoIcon, MoreIcon, PhoneIcon, VideoIcon } from './icons';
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

// Bản nháp chỉ ở RAM của đúng client đăng nhập; mất kết nối/đóng chat không được tự gửi hoặc xóa chữ.
const drafts = new WeakMap<SocialClient, Map<string, string>>();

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
    let version = 0;
    const load = () => {
      const request = ++version;
      void client.rest.listConversations().then(
        (r) => alive && request === version && setMeta(r.conversations.find((x) => x.id === cid) ?? null),
        () => undefined
      );
    };
    load();
    const off = client.realtime.on((frame) => {
      if (frame.t === 'conv' && frame.cid === cid) load();
    });
    const offState = client.realtime.onState((state) => { if (state === 'online') load(); });
    return () => {
      alive = false;
      off();
      offState();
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
  const call = (video: boolean) => {
    const query = new URLSearchParams({ cid, video: video ? '1' : '0', name: title });
    if (meta?.peer) query.set('uid', meta.peer.id);
    navigate(`/goi/moi?${query}`);
  };
  const lastMine = [...c.messages].reverse().find((m) => m.mine && !m.deleted);
  return (
    <div className="cu cu-screen chat-screen cu-social" data-zone="friends">
      <header
        className="inset-head chat-head"
        style={{
          background: 'var(--ct-surface)',
          borderBottom: '1px solid var(--ct-line)',
          padding: 'calc(10px + env(safe-area-inset-top)) 12px 10px',
          gap: 8
        }}
      >
        <button type="button" aria-label={t('back')} className={iconBtn} style={{ border: 0, background: 'transparent', color: 'var(--ct-accent)' }} onClick={() => navigate('/tin-nhan')}>
          <BackIcon />
        </button>
        <Avatar userId={meta?.peer?.id} name={title} cls="avatar" fallback={<img src={isGroup ? CU_CAST.wave : CU_CAST.mai} alt="" width={36} height={36} />} />
        <h1>{title}</h1>
        <button type="button" aria-label={t('chat.callVoice')} className={iconBtn} style={{ border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' }} onClick={() => call(false)}>
          <PhoneIcon />
        </button>
        <button type="button" aria-label={t('chat.callVideo')} className={iconBtn} style={{ border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' }} onClick={() => call(true)}>
          <VideoIcon />
        </button>
        {isGroup && (
          <button type="button" aria-label={t('group.info')} className={iconBtn} style={{ border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' }} onClick={() => setInfo(true)}>
            <InfoIcon />
          </button>
        )}
        {meta?.kind === 'dm' && meta.peer && (
          <button type="button" aria-label={t('safety.menu')} aria-expanded={safety} className={iconBtn} style={{ border: 0, background: 'var(--ct-surface-2)', color: 'var(--ct-accent)' }} onClick={() => setSafety((s) => !s)}>
            <MoreIcon />
          </button>
        )}
      </header>
      <div className="chat-strip">
        <ConnectionBar state={conn} />
      </div>
      {safety && meta?.peer && (
        <Suspense fallback={<p role="status" className="note" style={{ padding: '8px 12px', margin: 0 }}>{t('loading')}</p>}>
          <BlockReport
            client={client}
            cid={cid}
            peer={meta.peer}
            onClose={() => setSafety(false)}
            onBlocked={() => navigate('/tin-nhan')}
          />
        </Suspense>
      )}
      <div ref={box} onScroll={onScroll} className="chat-scroll" style={{ padding: '16px 16px 10px' }}>
        {c.hasMore && (
          <button type="button" className={secondaryBtn} onClick={() => void c.loadOlder()}>
            {t('chat.loadOlder')}
          </button>
        )}
        {empty ? (
          <EmptyState mood="ngu" cast="mai" size={120} title={t('chat.empty')} />
        ) : (
          <ul aria-label={t('chat.msgCount')} className="chat-list" style={{ gap: 12 }}>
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
        <div className="chat-strip chat-below">
          <button type="button" className="cta" onClick={toBottom}>
            {t('chat.newBelow')}
          </button>
        </div>
      )}
      {trackTyping && (
        <Suspense fallback={null}>
          <Typing client={client} cid={cid} names={names} />
        </Suspense>
      )}
      <Composer
        onSend={c.send}
        onSendMedia={c.sendMedia}
        initialText={drafts.get(client)?.get(cid)}
        onDraft={(text) => {
          const mine = drafts.get(client) ?? new Map<string, string>();
          if (text) mine.set(cid, text);
          else mine.delete(cid);
          drafts.set(client, mine);
        }}
      />
    </div>
  );
}

/** Một cuộc trò chuyện (`/tin-nhan/:id`) — đi qua cổng điều kiện chat trước. */
export function ChatScreen({ client, conversationId }: { client: SocialClient; conversationId: string }) {
  const t = useT();
  return (
    <Gate client={client} title={t('chat.title')}>
      <Conversation_ client={client} cid={conversationId} />
    </Gate>
  );
}
