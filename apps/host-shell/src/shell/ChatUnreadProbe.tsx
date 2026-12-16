import { useEffect } from 'react';
import { getAuthSession } from '@vietlearning/api-client/session';
import { getSocialClient } from '../social/client';

/** Giữ trùng với mfe-social (CHAT_UNREAD_EVENT) và mfe-learner (useChatUnread). */
const CHAT_UNREAD_EVENT = 'becutit:chat-unread';

/**
 * Hỏi MỘT lần số tin chưa đọc lúc rảnh (sau lần vẽ đầu) rồi phát sự kiện cho dòng "Tin nhắn" ở Hồ sơ. Chunk LƯỜI.
 * Lỗi / tính năng tắt / chưa đăng nhập ⇒ im lặng (chấm đỏ chỉ là gợi ý). Chỉ mount khi SOCIAL_ENTRY_ENABLED.
 */
export default function ChatUnreadProbe() {
  useEffect(() => {
    if (!navigator.onLine) return;
    let alive = true;
    void getAuthSession().info().then(async (user) => {
      if (!alive || user?.kind !== 'account') return;
      const { rest } = getSocialClient();
      const me = await rest.me();
      if (!alive || me.chatAvailable === false || me.ineligible) return;
      const r = await rest.listConversations();
      if (alive) window.dispatchEvent(new CustomEvent(CHAT_UNREAD_EVENT, { detail: r.conversations.reduce((a, c) => a + c.unread, 0) }));
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return null;
}
