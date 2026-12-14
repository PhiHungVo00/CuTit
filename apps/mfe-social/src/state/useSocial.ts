import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachmentMeta, ChatDraft, Conversation, ConnState, Message, QueuedChatMessage, SocialClient } from '../client/types';
import { errCode, isOffline, isUnavailable } from '../client/errors';

/**
 * Sự kiện (cửa sổ) báo tổng số tin chưa đọc, `detail` = số. MFE không import chéo nên Host và mfe-learner chỉ thống nhất
 * tên sự kiện (host-shell/src/shell/ChatDot.tsx, mfe-learner/src/profile/useChatUnread.ts): GIỮ BA CHUỖI TRÙNG NHAU.
 */
export const CHAT_UNREAD_EVENT = 'becutit:chat-unread';
export const emitUnread = (n: number) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHAT_UNREAD_EVENT, { detail: n }));
};

export type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; offline: boolean; unavailable: boolean };

function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[]): { state: Load<T>; reload: () => void; set: (d: T) => void } {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    fetcher().then(
      (data) => alive && setState({ status: 'ready', data }),
      (e) => alive && setState({ status: 'error', offline: isOffline(e), unavailable: isUnavailable(e) })
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { state, reload: useCallback(() => setN((x) => x + 1), []), set: useCallback((data: T) => setState({ status: 'ready', data }), []) };
}

export const useMe = (client: SocialClient) => useLoad(() => client.rest.me(), [client]);

export function useConnState(client: SocialClient): ConnState {
  const [s, setS] = useState<ConnState>(client.realtime.state);
  useEffect(() => {
    setS(client.realtime.state);
    return client.realtime.onState(setS);
  }, [client]);
  return s;
}

const byRecent = (a: Conversation, b: Conversation) => (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? '') || b.lastSeq - a.lastSeq;

/** Danh sách cuộc trò chuyện: sắp theo tin mới nhất, cập nhật theo khung WebSocket. */
export function useConversationList(client: SocialClient) {
  const load = useLoad(() => client.rest.listConversations().then((r) => [...r.conversations].sort(byRecent)), [client]);
  const { reload } = load;
  const data = load.state.status === 'ready' ? load.state.data : null;
  const list = useRef<Conversation[] | null>(null);
  list.current = data;
  const { set } = load;
  useEffect(() => {
    // REST có thể về trước hello_ok: lấy bù tin tới trong khoảng trống ấy, cả khi nối lại.
    const rt = client.realtime;
    let prev = rt.state;
    const offState = rt.onState((state) => {
      if (state === 'online' && prev !== 'online') reload();
      prev = state;
    });
    const off = rt.on((f) => {
      if (f.t === 'msg') {
        const cur = list.current;
        const m = f.message;
        const known = cur?.find((c) => c.id === m.cid);
        if (!cur || !known || m.seq > known.lastSeq + 1) return reload();
        if (m.seq <= known.lastSeq) return; // REST đã chứa tin này hoặc khung lặp
        const next = cur.map((c) =>
          c.id === m.cid
            ? { ...c, lastSeq: m.seq, unread: m.mine ? c.unread : c.unread + 1, lastMessage: { seq: m.seq, kind: m.kind, createdAt: m.createdAt, preview: m.body?.slice(0, 120) } }
            : c
        ).sort(byRecent);
        list.current = next; // nhiều khung có thể tới trước lần kết xuất tiếp theo
        set(next);
      } else if (f.t === 'conv' || (f.t === 'friend' && f.change === 'accepted')) reload();
    });
    rt.connect();
    return () => { off(); offState(); };
  }, [client, reload, set]);
  useEffect(() => {
    if (data) emitUnread(data.reduce((a, c) => a + c.unread, 0));
  }, [data]);
  return load;
}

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
  for (const m of incoming) map.set(m.id, m);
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

  const lastSeq = () => msgs.current.reduce((a, m) => Math.max(a, m.seq), 0);

  const fill = useCallback(async () => {
    // bù tới khi hết (mỗi trang tối đa pageMax)
    for (let i = 0; i < 20; i++) {
      const after = lastSeq();
      const page = await client.rest.listMessages(cid, { afterSeq: after });
      if (page.messages.length) {
        msgs.current = merge(msgs.current, page.messages);
        setMessages(msgs.current);
      }
      if (!page.hasMore) break;
    }
  }, [client, cid]);

  const resync = useCallback(() => {
    if (!gap.current) gap.current = fill().catch(() => undefined).finally(() => void (gap.current = null));
    return gap.current;
  }, [fill]);

  useEffect(() => {
    let alive = true;
    msgs.current = [];
    setMessages([]);
    setStatus('loading');
    client.rest.listMessages(cid, {}).then(
      (page) => {
        if (!alive) return;
        msgs.current = merge(msgs.current, page.messages);
        setMessages(msgs.current);
        setHasMore(page.hasMore);
        setStatus('ready');
      },
      (e) => {
        if (!alive) return;
        setErrState({ offline: isOffline(e), unavailable: isUnavailable(e) });
        setStatus('error');
      }
    );
    client.realtime.connect();
    const off = client.realtime.on((f) => {
      if (f.t === 'msg' && f.message.cid === cid) {
        const m = f.message;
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
        msgs.current = merge(msgs.current, [f.message]);
        setMessages(msgs.current);
      }
    });
    let prev = client.realtime.state;
    const offState = client.realtime.onState((s) => {
      if (s === 'online' && prev !== 'online') void resync();
      prev = s;
    });
    return () => {
      alive = false;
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
        msgs.current = merge(msgs.current, page.messages.filter((m) => m.id === id));
        setMessages(msgs.current);
      }
    },
    [client, cid]
  );

  const loadOlder = useCallback(async () => {
    const first = msgs.current[0]?.seq;
    if (!first) return;
    const page = await client.rest.listMessages(cid, { beforeSeq: first });
    msgs.current = merge(msgs.current, page.messages);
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
