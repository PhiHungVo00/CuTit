import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { request } from '@vietlearning/api-client';
import { ConversationListSchema, SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import { UnreadCountSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { nativePush } from './nativePush';

type BadgeKind = 'messages' | 'feedback';

// Chỉ đọc chỉ dấu thật của phiên đang mở. Không tự tạo khách, lưu nội dung
// tin nhắn, dùng dữ liệu của phiên khác hoặc coi payload push là số chưa đọc.
async function readUnread(kind: BadgeKind, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted || session.blockedReason()) return false;
  const owner = await session.info();
  if (!owner || (kind === 'messages' && owner.kind !== 'account')) return false;
  const current = async () => {
    if (signal.aborted || session.blockedReason()) return false;
    const now = await session.info();
    return !signal.aborted && !session.blockedReason() &&
      now?.userId === owner.userId && now.kind === owner.kind;
  };
  const getToken = async (rejected?: string) => {
    if (!await current()) throw new Error('Unread badge owner changed');
    const token = await session.getUserToken(owner, rejected);
    if (!await current()) throw new Error('Unread badge owner changed');
    return token;
  };
  if (!await current()) return false;
  if (kind === 'feedback') {
    const { count } = await request('/v1/feedback/mine/unread-count', {
      schema: UnreadCountSchema, signal, getToken,
    });
    return await current() && count > 0;
  }
  const me = await request('/v1/chat/settings', { schema: SocialMeSchema, signal, getToken });
  if (me.chatAvailable === false || me.ineligible || !await current()) return false;
  // Cùng phạm vi truy vấn với ChatUnreadProbe của Web, chỉ khi đang ở Bạn bè.
  const { conversations } = await request('/v1/chat/conversations', {
    schema: ConversationListSchema, signal, getToken,
  });
  return await current() && conversations.some(item => item.unread > 0);
}

const PUSH_REFRESH_MS = 3000;

function createBadgeStore(kind: BadgeKind) {
  const listeners = new Set<() => void>();
  let value = false;
  let foreground = false;
  let controller: AbortController | undefined;
  let lastOperation: AbortController | undefined;
  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;
  let dispose: (() => void) | undefined;

  const publish = (next: boolean) => {
    if (next === value) return;
    value = next;
    listeners.forEach(fn => fn());
  };
  const invalidate = () => {
    lastOperation?.abort();
    lastOperation = undefined;
    controller = undefined;
    if (pushTimer !== undefined) clearTimeout(pushTimer);
    pushTimer = undefined;
    queued = false;
    publish(false);
  };
  const refresh = (afterPush = false) => {
    if (!foreground || listeners.size === 0) return;
    if (controller) {
      if (afterPush) queued = true;
      return;
    }
    lastOperation?.abort();
    const operation = new AbortController();
    controller = lastOperation = operation;
    void readUnread(kind, operation.signal)
      .then(positive => {
        if (controller === operation && !operation.signal.aborted) publish(positive);
      }, () => {
        if (controller === operation && !operation.signal.aborted) publish(false);
      })
      .finally(() => {
        if (controller !== operation) return;
        controller = undefined;
        if (queued) {
          queued = false;
          refresh();
        }
      });
  };
  function start() {
    foreground = AppState.currentState !== 'inactive' && AppState.currentState !== 'background';
    const offUser = session.onUserChange(() => {
      invalidate();
      refresh();
    });
    const offEnd = session.onBeforeEnd(async () => { invalidate(); });
    const app = AppState.addEventListener('change', state => {
      foreground = state === 'active';
      invalidate();
      if (foreground) refresh();
    });
    // Push hợp lệ là tín hiệu đọc lại, không phải số đếm. Gộp nhiều sự kiện
    // liên tiếp để không spam Gateway; không có bộ thăm dò nền.
    const offPush = nativePush.onPushReceived(event => {
      if (!foreground || event.type !== (kind === 'messages' ? 'msg' : 'feedback')) return;
      if (pushTimer !== undefined) return;
      pushTimer = setTimeout(() => {
        pushTimer = undefined;
        refresh(true);
      }, PUSH_REFRESH_MS);
    });
    dispose = () => { offUser(); offEnd(); app.remove(); offPush(); };
    refresh();
  }

  return {
    refresh,
    snapshot: () => value,
    subscribe(fn: () => void) {
      listeners.add(fn);
      if (listeners.size === 1) start();
      return () => {
        listeners.delete(fn);
        if (listeners.size !== 0) return;
        dispose?.();
        dispose = undefined;
        foreground = false;
        invalidate();
      };
    },
  };
}

// Hồ sơ và thanh tab chia sẻ cùng một lần đọc; không còn UI thì xóa dấu
// và hủy truy vấn. Store chỉ chứa boolean, không chứa nội dung/ID tài khoản.
const stores = {
  messages: createBadgeStore('messages'),
  feedback: createBadgeStore('feedback'),
};
const subscribeNothing = () => () => undefined;
const empty = () => false;

export function useUnreadBadge(kind: BadgeKind, enabled = true, refreshKey?: string): boolean {
  const store = stores[kind];
  const previous = useRef(refreshKey);
  const positive = useSyncExternalStore(
    enabled ? store.subscribe : subscribeNothing,
    enabled ? store.snapshot : empty,
  );
  useEffect(() => {
    if (previous.current !== refreshKey) {
      previous.current = refreshKey;
      if (enabled && refreshKey !== undefined) store.refresh();
    }
  }, [enabled, refreshKey, store]);
  return enabled && positive;
}
