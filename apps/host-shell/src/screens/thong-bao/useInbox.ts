import { useEffect, useState } from 'react';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { loadInbox, type InboxItem } from './inbox';

type Inbox = { userId?: string; items: InboxItem[]; status: 'loading' | 'offline' | 'error' | 'ready' };
const storageKey = (userId: string) => `becutit.notifications.read:${userId}`;
const READ_EVENT = 'becutit:notifications-read';

// Chuông nằm ở nhiều màn: giữ kết quả 60 giây để không ăn vào hạn mức chung /v1 mỗi lần chuyển màn.
const TTL_MS = 60_000;
let cache: { userId: string; at: number; items: Promise<InboxItem[]> } | undefined;
export const clearInboxCache = () => { cache = undefined; };

function cachedInbox(userId: string): Promise<InboxItem[]> {
  if (cache?.userId === userId && Date.now() - cache.at < TTL_MS) return cache.items;
  const items = loadInbox(new AbortController().signal);
  cache = { userId, at: Date.now(), items };
  items.catch(() => { if (cache?.items === items) cache = undefined; });
  return items;
}

function readSeen(userId: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveSeen(userId: string, itemIds: string[]) {
  if (!itemIds.length) return;
  try {
    const existing = readSeen(userId).filter((id) => !itemIds.includes(id));
    localStorage.setItem(storageKey(userId), JSON.stringify([...existing, ...itemIds].slice(-200)));
    window.dispatchEvent(new Event(READ_EVENT));
  } catch {
    // Việc mở liên kết vẫn hoạt động khi trình duyệt chặn lưu.
  }
}

export function markInboxItemRead(userId: string | undefined, item: InboxItem) {
  if (!userId || !item.unread || item.kind === 'feedback') return;
  saveSeen(userId, [item.id]);
}

export function markAllInboxItemsRead(userId: string | undefined, items: InboxItem[]) {
  if (!userId) return;
  const ids = items.filter((item) => item.unread && item.kind !== 'feedback').map((item) => item.id);
  saveSeen(userId, ids);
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
      const items = await cachedInbox(userId).catch(() => null);
      if (current.signal.aborted) return;
      if (!items) {
        setInbox({ userId, items: [], status: 'error' });
        return;
      }
      if (current.signal.aborted || (await auth.info().catch(() => null))?.userId !== userId) return;
      if (current.signal.aborted) return;
      const seen = new Set(readSeen(userId));
      setInbox({
        userId, status: 'ready',
        items: items.map((item) => seen.has(item.id) ? { ...item, unread: false } : item)
      });
    };
    const reset = () => {
      clearInboxCache();
      setInbox({ items: [], status: navigator.onLine ? 'loading' : 'offline' });
      void refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === AUTH_STORAGE_KEY || event.key === null) reset();
      else if (event.key.startsWith('becutit.notifications.read:')) void refresh();
    };
    const onRead = () => {
      setInbox((prev) => {
        if (!prev.userId) return prev;
        const seen = new Set(readSeen(prev.userId));
        return { ...prev, items: prev.items.map((item) => seen.has(item.id) ? { ...item, unread: false } : item) };
      });
    };
    const stop = auth.onUserChange(reset);
    window.addEventListener('storage', onStorage);
    window.addEventListener(READ_EVENT, onRead);
    window.addEventListener('online', reset);
    window.addEventListener('offline', reset);
    window.addEventListener('focus', refresh);
    void refresh();
    return () => {
      request?.abort();
      stop();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(READ_EVENT, onRead);
      window.removeEventListener('online', reset);
      window.removeEventListener('offline', reset);
      window.removeEventListener('focus', refresh);
    };
  }, [refreshKey]);
  return inbox;
}
