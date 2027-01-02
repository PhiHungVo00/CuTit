import { useCallback, useEffect, useRef, useState } from 'react';
import type { Conversation, ConnState, SocialClient } from '../client/types';
import { isOffline, isUnavailable } from '../client/errors';

/**
 * Sự kiện (cửa sổ) báo tổng số tin chưa đọc, `detail` = số. MFE không import chéo nên Host và mfe-learner chỉ thống nhất
 * tên sự kiện (host-shell/src/shell/ChatDot.tsx, mfe-learner/src/profile/useChatUnread.ts): GIỮ BA CHUỖI TRÙNG NHAU.
 */
export const CHAT_UNREAD_EVENT = 'becutit:chat-unread';
export const emitUnread = (n: number) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHAT_UNREAD_EVENT, { detail: n }));
};

export type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; offline: boolean; unavailable: boolean };

export function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[]): { state: Load<T>; reload: () => void; set: (d: T) => void } {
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
      } else if (f.t === 'conv' || f.t === 'member' || (f.t === 'restore' && f.message.moderated) || (f.t === 'friend' && f.change === 'accepted')) reload();
    });
    rt.connect();
    return () => { off(); offState(); };
  }, [client, reload, set]);
  useEffect(() => {
    if (data) emitUnread(data.reduce((a, c) => a + c.unread, 0));
  }, [data]);
  return load;
}
