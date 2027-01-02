import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GatewayRequestError } from '@vietlearning/api-client';
import { session } from '../auth/session';
import { isOnlineNow, setOnlineStatus } from '../shell/networkStatus';
import { loadInbox, type InboxItem } from './inbox';

export type InboxState = {
  userId?: string;
  items: InboxItem[];
  status: 'loading' | 'offline' | 'error' | 'ready';
};

const storageKey = (userId: string) => `becutit.notifications.read:${userId}`;
const TTL_MS = 60_000;

let cache: { userId: string; at: number; items: Promise<InboxItem[]> } | undefined;
const readListeners = new Set<() => void>();

export const clearInboxCache = () => {
  cache = undefined;
};

function notifyReadListeners() {
  readListeners.forEach(fn => fn());
}

function cachedInbox(userId: string): Promise<InboxItem[]> {
  if (cache?.userId === userId && Date.now() - cache.at < TTL_MS) return cache.items;
  const items = loadInbox(new AbortController().signal);
  cache = { userId, at: Date.now(), items };
  items.catch(() => {
    if (cache?.items === items) cache = undefined;
  });
  return items;
}

async function readSeen(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const ids: unknown = JSON.parse(raw);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

async function saveSeen(userId: string, itemIds: string[]): Promise<void> {
  if (!itemIds.length) return;
  try {
    const existing = (await readSeen(userId)).filter(id => !itemIds.includes(id));
    await AsyncStorage.setItem(storageKey(userId), JSON.stringify([...existing, ...itemIds].slice(-200)));
    notifyReadListeners();
  } catch {
    // Việc mở liên kết vẫn hoạt động khi không ghi được bộ nhớ máy.
  }
}

export function markInboxItemRead(userId: string | undefined, item: InboxItem) {
  if (!userId || !item.unread || item.kind === 'feedback') return;
  void saveSeen(userId, [item.id]);
}

export function markAllInboxItemsRead(userId: string | undefined, items: InboxItem[]) {
  if (!userId) return;
  const ids = items.filter(item => item.unread && item.kind !== 'feedback').map(item => item.id);
  void saveSeen(userId, ids);
}

export function useInbox(refreshKey?: string): InboxState {
  const [inbox, setInbox] = useState<InboxState>({ items: [], status: 'loading' });

  useEffect(() => {
    let alive = true;
    let currentReq: AbortController | undefined;

    const refresh = async () => {
      currentReq?.abort();
      const op = (currentReq = new AbortController());
      const info = await session.info().catch(() => null);
      if (!alive || op.signal.aborted) return;
      const userId = info?.userId;
      if (!userId || session.blockedReason()) {
        setInbox({ items: [], status: 'ready' });
        return;
      }
      if (!isOnlineNow()) {
        setInbox({ userId, items: [], status: 'offline' });
        return;
      }
      let failure: unknown;
      const items = await cachedInbox(userId).catch(err => {
        failure = err;
        return null;
      });
      if (!alive || op.signal.aborted) return;
      if (!items) {
        const failureKind = (failure as { kind?: string } | null)?.kind;
        const isNetworkOffline =
          failureKind === 'offline' ||
          (failure instanceof GatewayRequestError && failure.kind === 'offline');
        const isTimeout =
          failureKind === 'timeout' ||
          (failure instanceof GatewayRequestError && failure.kind === 'timeout');
        // Timeout riêng của hộp thông báo không được bật dải ngoại tuyến toàn app.
        if (isNetworkOffline) setOnlineStatus(false);
        const showOffline = !isOnlineNow() || isNetworkOffline || isTimeout;
        setInbox({ userId, items: [], status: showOffline ? 'offline' : 'error' });
        return;
      }
      setOnlineStatus(true);
      const afterInfo = await session.info().catch(() => null);
      if (!alive || op.signal.aborted || afterInfo?.userId !== userId) return;
      const seen = new Set(await readSeen(userId));
      if (!alive || op.signal.aborted) return;
      setInbox({
        userId,
        status: 'ready',
        items: items.map(item => (seen.has(item.id) ? { ...item, unread: false } : item)),
      });
    };

    const reset = () => {
      clearInboxCache();
      if (alive) setInbox({ items: [], status: 'loading' });
      void refresh();
    };

    const onRead = () => {
      void (async () => {
        const info = await session.info().catch(() => null);
        const userId = info?.userId;
        if (!alive || !userId) return;
        const seen = new Set(await readSeen(userId));
        if (!alive) return;
        setInbox(prev => {
          if (prev.userId !== userId) return prev;
          return {
            ...prev,
            items: prev.items.map(item => (seen.has(item.id) ? { ...item, unread: false } : item)),
          };
        });
      })();
    };

    readListeners.add(onRead);
    const stopUser = session.onUserChange(reset);
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    void refresh();

    return () => {
      alive = false;
      currentReq?.abort();
      readListeners.delete(onRead);
      stopUser();
      appSub.remove();
    };
  }, [refreshKey]);

  return inbox;
}
