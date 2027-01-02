import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachmentMeta, ChatDraft, Message, QueuedChatMessage, SocialClient } from '../client/types';
import { errCode, isOffline, isUnavailable } from '../client/errors';

export type MediaKind = 'image' | 'voice';
type RejectedDraft = { draft: ChatDraft; error?: string };

const uuid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/[x]/g, () => ((Math.random() * 16) | 0).toString(16));

const sortSeq = (l: Message[]) => [...l].sort((a, b) => a.seq - b.seq);
/** Gộp theo `id`; bản mới thay bản cũ (thu hồi/hoàn tác/đã chặn đổi nội dung cùng id). */
const merge = (cur: Message[], incoming: Message[]): Message[] => {
  const map = new Map(cur.map((m) => [m.id, m]));
  for (const m of incoming) {
    if (!map.get(m.id)?.moderated || m.moderated) map.set(m.id, m);
  }
  return sortSeq([...map.values()]);
};

/**
 * Một cuộc trò chuyện: tin sắp theo `seq`; tin chờ gửi nằm cuối; khung `msg` đúng `lastSeq+1` thì nhận, trùng bỏ,
 * nhảy cách thì bù bằng `afterSeq`; nối lại thì bù lần nữa. Gửi lại luôn giữ NGUYÊN `clientMsgId` (server chống trùng).
 */
export function useConversation(client: SocialClient, cid: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const { outbox } = client;
  const [queued, setQueued] = useState(() => outbox.pending(cid));
  const [rejected, setRejected] = useState<RejectedDraft[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errState, setErrState] = useState({ offline: false, unavailable: false });
  const [hasMore, setHasMore] = useState(false);
  const [reload, setReload] = useState(0);
  const msgs = useRef<Message[]>([]);
  msgs.current = messages;
  const gap = useRef<Promise<void> | null>(null);
  const historyRevision = useRef(0);
  const moderated = useRef(new Map<string, Message>());
  const withModeration = (rows: Message[]) => rows.map((message) => moderated.current.get(message.id) ?? message);

  const lastSeq = () => msgs.current.reduce((a, m) => Math.max(a, m.seq), 0);

  const fill = useCallback(async () => {
    const revision = historyRevision.current;
    // bù tới khi hết (mỗi trang tối đa pageMax)
    for (let i = 0; i < 20; i++) {
      const after = lastSeq();
      const page = await client.rest.listMessages(cid, { afterSeq: after });
      if (historyRevision.current !== revision) return;
      if (page.messages.length) {
        msgs.current = merge(msgs.current, withModeration(page.messages));
        setMessages(msgs.current);
      }
      if (!page.hasMore) break;
    }
  }, [client, cid]);

  const resync = useCallback(() => {
    if (!gap.current) {
      const task = fill().catch(() => undefined).finally(() => {
        if (gap.current === task) gap.current = null;
      });
      gap.current = task;
    }
    return gap.current;
  }, [fill]);

  useEffect(() => {
    let alive = true;
    let receivedHistory = false;
    let needsCatchup = false;
    const revision = ++historyRevision.current;
    gap.current = null;
    moderated.current.clear();
    msgs.current = [];
    setMessages([]);
    setStatus('loading');
    client.rest.listMessages(cid, {}).then(
      (page) => {
        if (!alive || historyRevision.current !== revision) return;
        receivedHistory = true;
        msgs.current = merge(msgs.current, withModeration(page.messages));
        setMessages(msgs.current);
        setHasMore(page.hasMore);
        setStatus('ready');
        if (needsCatchup) void resync();
      },
      (e) => {
        if (!alive || historyRevision.current !== revision) return;
        setErrState({ offline: isOffline(e), unavailable: isUnavailable(e) });
        setStatus('error');
      }
    );
    client.realtime.connect();
    const off = client.realtime.on((f) => {
      if (f.t === 'msg' && f.message.cid === cid) {
        const m = moderated.current.get(f.message.id) ?? f.message;
        const last = lastSeq();
        if (msgs.current.some((x) => x.id === m.id)) return; // trùng
        if (m.seq > last + 1 && last > 0) void resync(); // nhảy cách: bù đủ rồi mới áp theo thứ tự
        else {
          msgs.current = merge(msgs.current, [m]);
          setMessages(msgs.current);
        }
      } else if (f.t === 'recall' && f.cid === cid) {
        msgs.current = msgs.current.map((m) => (m.id === f.messageId ? { ...m, deleted: true, body: undefined, attachment: undefined } : m));
        setMessages(msgs.current);
      } else if (f.t === 'restore' && f.message.cid === cid) {
        if (f.message.moderated) {
          moderated.current.set(f.message.id, f.message);
          if (!msgs.current.some((message) => message.id === f.message.id)) return;
        }
        msgs.current = merge(msgs.current, [f.message]);
        setMessages(msgs.current);
      } else if (f.t === 'member' && f.cid === cid && f.change === 'removed') {
        historyRevision.current++;
        setReload((n) => n + 1);
      }
    });
    let prev = client.realtime.state;
    const offState = client.realtime.onState((s) => {
      if (s === 'online' && prev !== 'online') {
        if (receivedHistory) {
          // afterSeq không cập nhật những tin cùng seq đã bị xóa lúc mất kết nối.
          historyRevision.current++;
          setReload((n) => n + 1);
        } else {
          needsCatchup = true;
        }
      }
      prev = s;
    });
    return () => {
      alive = false;
      historyRevision.current++;
      off();
      offState();
    };
  }, [client, cid, reload, resync]);

  useEffect(() => {
    const sync = () => setQueued(outbox.pending(cid));
    const offChange = outbox.onChange(sync);
    const offSent = outbox.onSent(({ item, id, seq, createdAt }) => {
      if (item.cid !== cid || msgs.current.some((message) => message.id === id)) return;
      const previous = lastSeq();
      if (previous > 0 && seq > previous + 1) void resync();
      const message: Message = { id, cid, seq, kind: item.kind, createdAt, mine: true };
      if (item.kind === 'text') message.body = item.body;
      else if (item.attachmentId) message.attachment = { id: item.attachmentId, media: item.kind, ...item.meta };
      msgs.current = merge(msgs.current, [message]);
      setMessages(msgs.current);
    });
    sync();
    return () => {
      offChange();
      offSent();
    };
  }, [outbox, cid, resync]);

  const enqueue = useCallback(
    (draft: ChatDraft) => {
      void outbox.enqueue(draft).then(
        () => setRejected((items) => items.filter((item) => item.draft.clientMsgId !== draft.clientMsgId)),
        (error) => setRejected((items) => [
          ...items.filter((item) => item.draft.clientMsgId !== draft.clientMsgId),
          { draft, error: errCode(error) }
        ])
      );
    },
    [outbox]
  );
  const send = (body: string) => enqueue({ cid, clientMsgId: uuid(), kind: 'text', body });
  const sendMedia = (kind: MediaKind, blob: Blob, meta: AttachmentMeta) =>
    enqueue({ cid, clientMsgId: uuid(), kind, blob, meta });
  const resend = (id: string) => {
    const item = rejected.find(({ draft }) => draft.clientMsgId === id);
    if (item) enqueue(item.draft);
    else void outbox.retry(id);
  };
  const discard = (id: string) => {
    setRejected((items) => items.filter(({ draft }) => draft.clientMsgId !== id));
    void outbox.discard(id);
  };

  const recall = useCallback(
    async (id: string) => {
      await client.rest.recall(id);
      msgs.current = msgs.current.map((m) => (m.id === id ? { ...m, deleted: true, body: undefined } : m));
      setMessages(msgs.current);
    },
    [client]
  );
  const restore = useCallback(
    async (id: string) => {
      await client.rest.restore(id);
      // tin hoàn tác có seq CŨ nên resync(afterSeq=mới nhất) không thấy: tải đúng trang chứa nó rồi gộp theo id
      const seq = msgs.current.find((m) => m.id === id)?.seq;
      if (seq) {
        const page = await client.rest.listMessages(cid, { afterSeq: seq - 1 > 0 ? seq - 1 : undefined, limit: 1 });
        msgs.current = merge(msgs.current, withModeration(page.messages.filter((m) => m.id === id)));
        setMessages(msgs.current);
      }
    },
    [client, cid]
  );

  const loadOlder = useCallback(async () => {
    const revision = historyRevision.current;
    const first = msgs.current[0]?.seq;
    if (!first) return;
    const page = await client.rest.listMessages(cid, { beforeSeq: first });
    if (historyRevision.current !== revision) return;
    msgs.current = merge(msgs.current, withModeration(page.messages));
    setMessages(msgs.current);
    setHasMore(page.hasMore);
  }, [client, cid]);

  const markRead = useCallback(() => {
    const s = lastSeq();
    if (s > 0) client.rest.markRead(cid, s).catch(() => undefined);
  }, [client, cid]);

  const pending: QueuedChatMessage[] = [
    ...queued,
    ...rejected.map(({ draft, error }) => ({ ...draft, error, status: 'failed' as const, unsaved: true }))
  ];
  return { messages, pending, status, errState, hasMore, loadOlder, send, sendMedia, resend, discard, recall, restore, markRead, retry: () => setReload((n) => n + 1) };
}
