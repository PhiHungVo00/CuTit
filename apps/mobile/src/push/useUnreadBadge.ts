import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { request } from '@vietlearning/api-client';
import { ConversationListSchema, SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import { UnreadCountSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { nativePush } from './nativePush';

type StoreKind = 'messages' | 'feedback';
/** feedback = phản hồi góp ý mới; notices = lời nhắc về ảnh, tên; profile = có một trong hai (chấm ở tab Hồ sơ) */
type BadgeKind = StoreKind | 'notices' | 'profile';
const REPLY = 1;
const NOTICE = 2;

// Chỉ đọc chỉ dấu thật của phiên đang mở. Không tự tạo khách, lưu nội dung
// tin nhắn, dùng dữ liệu của phiên khác hoặc coi payload push là số chưa đọc.
async function readUnread(kind: StoreKind, signal: AbortSignal): Promise<number> {
  if (signal.aborted || session.blockedReason()) return 0;
  const owner = await session.info();
  if (!owner || (kind === 'messages' && owner.kind !== 'account')) return 0;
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
  if (!await current()) return 0;
  if (kind === 'feedback') {
    const { count, profile = 0 } = await request('/v1/feedback/mine/unread-count', {
      schema: UnreadCountSchema, signal, getToken,
    });
    return await current() ? (count > 0 ? REPLY : 0) | (profile > 0 ? NOTICE : 0) : 0;
  }
  const me = await request('/v1/chat/settings', { schema: SocialMeSchema, signal, getToken });
  if (me.chatAvailable === false || me.ineligible || !await current()) return 0;
  // Cùng phạm vi truy vấn với ChatUnreadProbe của Web, chỉ khi đang ở Bạn bè.
  const { conversations } = await request('/v1/chat/conversations', {
    schema: ConversationListSchema, signal, getToken,
  });
  return await current() && conversations.some(item => item.unread > 0) ? 1 : 0;
}

const PUSH_REFRESH_MS = 3000;

function createBadgeStore(kind: StoreKind) {
  const listeners = new Set<() => void>();
  let value = 0;
  let foreground = false;
  let controller: AbortController | undefined;
  let lastOperation: AbortController | undefined;
  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;
  let dispose: (() => void) | undefined;

  const publish = (next: number) => {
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
    publish(0);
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
      .then(next => {
        if (controller === operation && !operation.signal.aborted) publish(next);
      }, () => {
        if (controller === operation && !operation.signal.aborted) publish(0);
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
// và hủy truy vấn. Store chỉ chứa cờ có/không, không chứa nội dung/ID tài khoản.
const stores = {
  messages: createBadgeStore('messages'),
  feedback: createBadgeStore('feedback'),
};
const views = {
  messages: { store: stores.messages, mask: 1 },
  feedback: { store: stores.feedback, mask: REPLY },
  notices: { store: stores.feedback, mask: NOTICE },
  profile: { store: stores.feedback, mask: REPLY | NOTICE },
};
/** Đọc lại sau khi người học đóng lời nhắc hoặc đã đổi ảnh, tên */
export const refreshProfileBadge = () => stores.feedback.refresh();
const subscribeNothing = () => () => undefined;
const empty = () => 0;

export function useUnreadBadge(kind: BadgeKind, enabled = true, refreshKey?: string): boolean {
  const { store, mask } = views[kind];
  const previous = useRef(refreshKey);
  const flags = useSyncExternalStore(
    enabled ? store.subscribe : subscribeNothing,
    enabled ? store.snapshot : empty,
  );
  useEffect(() => {
    if (previous.current !== refreshKey) {
      previous.current = refreshKey;
      if (enabled && refreshKey !== undefined) store.refresh();
    }
  }, [enabled, refreshKey, store]);
  return enabled && (flags & mask) !== 0;
}
