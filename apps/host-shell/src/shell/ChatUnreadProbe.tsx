import { useEffect } from 'react';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { getSocialClient } from '../social/client';

const publish = (n: number) => window.dispatchEvent(new CustomEvent('becutit:chat-unread', { detail: n }));

/** Đọc khi mở Bạn bè hoặc đổi phiên trong màn này, không thăm dò nền hay giữ số của phiên cũ. */
export default function ChatUnreadProbe() {
  useEffect(() => {
    const session = getAuthSession();
    let revision = 0;
    const read = async () => {
      const mine = ++revision;
      publish(0);
      if (!navigator.onLine) return;
      try {
        const owner = await session.info();
        if (mine !== revision || owner?.kind !== 'account') return;
        const { rest } = getSocialClient();
        const me = await rest.me();
        if (mine !== revision || me.chatAvailable === false || me.ineligible) return;
        const { conversations } = await rest.listConversations();
        const current = await session.info();
        if (mine === revision && !session.blockedReason() && current?.kind === 'account' && current.userId === owner.userId)
          publish(conversations.reduce((n, c) => n + c.unread, 0));
      } catch { /* Lỗi mạng/phiên: giữ số 0. */ }
    };
    const off = session.onUserChange(read);
    const storage = (e: StorageEvent) => { if (!e.key || e.key === AUTH_STORAGE_KEY) read(); };
    window.addEventListener('storage', storage);
    read();
    return () => { revision++; off(); window.removeEventListener('storage', storage); };
  }, []);
  return null;
}
