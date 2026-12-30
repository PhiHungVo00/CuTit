import { useEffect, useState } from 'react';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { loadInbox, type InboxItem } from './inbox';

type Inbox = { userId?: string; items: InboxItem[]; status: 'loading' | 'offline' | 'ready' };
const storageKey = (userId: string) => `becutit.notifications.read:${userId}`;

function readSeen(userId: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markInboxItemRead(userId: string | undefined, item: InboxItem) {
  if (!userId || !item.unread || item.kind === 'feedback') return;
  try {
    const ids = readSeen(userId).filter((id) => id !== item.id);
    localStorage.setItem(storageKey(userId), JSON.stringify([...ids.slice(-199), item.id]));
  } catch {
    // Việc mở liên kết vẫn hoạt động khi trình duyệt chặn lưu.
  }
}

export function useInbox(refreshKey?: string): Inbox {
  const [inbox, setInbox] = useState<Inbox>({ items: [], status: navigator.onLine ? 'loading' : 'offline' });
  useEffect(() => {
    const auth = getAuthSession();
    let request: AbortController | undefined;
    const refresh = async () => {
      request?.abort();
      if (!navigator.onLine) {
        setInbox({ items: [], status: 'offline' });
        return;
      }
      const current = request = new AbortController();
      const userId = (await auth.info().catch(() => null))?.userId;
      if (current.signal.aborted) return;
      if (!userId || auth.blockedReason()) {
        setInbox({ items: [], status: 'ready' });
        return;
      }
      const items = await loadInbox(current.signal);
      if (current.signal.aborted || (await auth.info().catch(() => null))?.userId !== userId) return;
      if (current.signal.aborted) return;
      const seen = new Set(readSeen(userId));
      setInbox({
        userId, status: 'ready',
        items: items.map((item) => seen.has(item.id) ? { ...item, unread: false } : item)
      });
    };
    const reset = () => {
      setInbox({ items: [], status: navigator.onLine ? 'loading' : 'offline' });
      void refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === AUTH_STORAGE_KEY || event.key === null) reset();
      else if (event.key.startsWith('becutit.notifications.read:')) void refresh();
    };
    const stop = auth.onUserChange(reset);
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', reset);
    window.addEventListener('offline', reset);
    window.addEventListener('focus', refresh);
    void refresh();
    return () => {
      request?.abort();
      stop();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', reset);
      window.removeEventListener('offline', reset);
      window.removeEventListener('focus', refresh);
    };
  }, [refreshKey]);
  return inbox;
}
