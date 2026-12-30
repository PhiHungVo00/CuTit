import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { GatewayRequestError, request } from '@vietlearning/api-client';
import { ConversationListSchema, type Conversation, type WsServerFrame } from '@vietlearning/contracts/api/chat-social';
import { authErrorMessage, session, type AuthUser } from '../auth/session';

export type RealtimeConnectionState = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'closed';

// Socket nhận cuộc gọi vốn đã được App quản lý. Chỉ chuyển tín hiệu đọc lại
// của đúng chủ phiên, KHÔNG phát socket khác và KHÔNG giữ nội dung tin.
const listeners = new Set<(owner: string) => void>();
const stateListeners = new Set<(owner: string, state: RealtimeConnectionState) => void>();
let currentSocketState: { owner: string; state: RealtimeConnectionState } | undefined;

export function invalidateInboxFromRealtime(owner: string, frame?: Pick<WsServerFrame, 't'>): void {
  if (frame && !['msg', 'recall', 'restore', 'read', 'conv', 'member', 'friend'].includes(frame.t)) return;
  listeners.forEach(fn => fn(owner));
}

export function publishRealtimeConnectionState(owner: string, state: RealtimeConnectionState): void {
  currentSocketState = state === 'closed' ? undefined : { owner, state };
  stateListeners.forEach(fn => fn(owner, state));
}

const REFRESH_DELAY_MS = 2000;
type InboxOwner = Pick<AuthUser, 'kind' | 'userId'>;

export function useInboxRealtime() {
  const [items, setItems] = useState<Conversation[]>();
  const [cursor, setCursor] = useState<string | null>();
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const [offline, setOffline] = useState(false);
  const [connState, setConnState] = useState<RealtimeConnectionState>('idle');
  const loadRef = useRef<(more?: string) => void>(() => undefined);

  useEffect(() => {
    let owner: InboxOwner | undefined;
    let active = AppState.currentState === 'active';
    let closed = false;
    let operation: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reread = false;
    let nextCursor: string | null | undefined;

    const cancel = () => {
      operation?.abort();
      operation = undefined;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      reread = false;
      nextCursor = undefined;
      setItems(undefined);
      setCursor(undefined);
      setNotice('');
      setOffline(false);
      setConnState('idle');
      setBusy(true);
    };
    const closeOwner = () => {
      // Gate sẽ mở một hộp thư mới cho phiên mới. Màn cũ không tự đọc
      // tài khoản khác kể cả nếu phiên chuyển giữa hai lần await.
      closed = true;
      cancel();
    };
    const current = async (signal: AbortSignal, viewer: InboxOwner) => {
      if (signal.aborted || closed || !active) return false;
      if (session.blockedReason()) { closeOwner(); return false; }
      const info = await session.info();
      if (signal.aborted || closed || !active) return false;
      if (session.blockedReason() || info?.kind !== viewer.kind || info.userId !== viewer.userId) {
        closeOwner();
        return false;
      }
      return true;
    };
    const schedule = () => {
      if (closed || !active || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (operation) reread = true;
        else void read();
      }, REFRESH_DELAY_MS);
    };
    const read = async (more?: string) => {
      if (closed || !active || operation || (more !== undefined && more !== nextCursor)) return;
      const reading = new AbortController();
      operation = reading;
      const { signal } = reading;
      setBusy(true);
      setNotice('');
      setOffline(false);
      try {
        const info = await session.info();
        if (signal.aborted || closed || !active) return;
        if (session.blockedReason() || (owner && (owner.userId !== info?.userId || owner.kind !== info.kind))) {
          return closeOwner();
        }
        if (!info || info.kind !== 'account') return;
        const viewer = owner ??= { userId: info.userId, kind: info.kind };
        const getToken = async (rejected?: string) => {
          if (!await current(signal, viewer)) throw new Error('Inbox owner changed');
          const token = await session.getUserToken(viewer, rejected);
          if (!await current(signal, viewer)) throw new Error('Inbox owner changed');
          return token;
        };
        if (!await current(signal, viewer)) return;
        const page = await request('/v1/chat/conversations' +
          (more ? '?cursor=' + encodeURIComponent(more) : ''), {
          schema: ConversationListSchema, signal, getToken,
        });
        if (!await current(signal, viewer)) return;
        nextCursor = page.nextCursor;
        setOffline(false);
        setItems(prev => more
          ? [...(prev ?? []), ...page.conversations.filter(item => !prev?.some(old => old.id === item.id))]
          : page.conversations);
        setCursor(page.nextCursor);
      } catch (error) {
        if (!signal.aborted && active && !closed) {
          const isOff = error instanceof GatewayRequestError && (error.kind === 'offline' || error.kind === 'timeout');
          setOffline(isOff);
          setNotice(authErrorMessage(error));
        }
      } finally {
        if (operation !== reading) return;
        operation = undefined;
        if (!closed && active) {
          setBusy(false);
          if (reread) {
            reread = false;
            schedule();
          }
        }
      }
    };

    loadRef.current = more => { void read(more); };
    const offBeforeEnd = session.onBeforeEnd(async () => { closeOwner(); });
    const offUser = session.onUserChange(closeOwner);
    const offFrame = (id: string) => {
      if (owner?.userId === id && !closed && active) schedule();
    };
    const offConn = (id: string, state: RealtimeConnectionState) => {
      if (owner?.userId === id && !closed && active) {
        setConnState(state);
        if (state === 'online') setOffline(false);
      }
    };
    listeners.add(offFrame);
    stateListeners.add(offConn);
    void session.info().then(info => {
      if (closed || !active || !info || info.kind !== 'account') return;
      if (currentSocketState?.owner === info.userId) setConnState(currentSocketState.state);
    }).catch(() => undefined);
    const app = AppState.addEventListener('change', status => {
      const next = status === 'active';
      if (next === active) return;
      active = next;
      cancel();
      if (active && !closed) void read();
    });
    if (active) void read();
    return () => {
      closed = true;
      operation?.abort();
      if (timer !== undefined) clearTimeout(timer);
      loadRef.current = () => undefined;
      offBeforeEnd();
      offUser();
      listeners.delete(offFrame);
      stateListeners.delete(offConn);
      app.remove();
    };
  }, []);

  return { items, cursor, busy, notice, offline, connState, load: (more?: string) => loadRef.current(more) };
}
