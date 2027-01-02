/**
 * Trạng thái mạng tức thời của ứng dụng, kết hợp sự kiện hệ điều hành
 * (`@react-native-community/netinfo`, Android & iOS) với kết quả gọi Gateway
 * / ServiceNotice / đồng bộ.
 *
 * - Tắt reachability chủ động (`reachabilityShouldRun: () => false`) để thư
 *   viện không tự gọi URL bên thứ ba (mặc định là clients3.google.com).
 * - Trạng thái chưa biết / `null` KHÔNG được coi là mất mạng.
 */
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { GatewayRequestError } from '@vietlearning/api-client';

export interface NetworkSnapshot {
  type?: NetInfoState['type'] | string | null;
  isConnected?: boolean | null;
}

let online = true;
let configured = false;
let refCount = 0;
let stopOsListener: (() => void) | null = null;
let lastOsOnline: boolean | null = null;

const listeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

/**
 * Suy ra trạng thái có mạng từ `NetInfoState`.
 * Chỉ dùng `type` và `isConnected` (không dùng `isInternetReachable` vì khi tắt
 * reachability chủ động, JS của NetInfo luôn gán `isInternetReachable = false`
 * trên iOS và khi native không trả boolean).
 */
export function onlineFromNetInfo(
  state: NetworkSnapshot | null | undefined,
): boolean | null {
  if (!state || !state.type || state.type === 'unknown' || typeof state.isConnected !== 'boolean') {
    return null;
  }
  return state.isConnected;
}

function configureNetInfoOnce(): void {
  if (configured) return;
  configured = true;
  NetInfo.configure({
    reachabilityShouldRun: () => false,
    // Cố ý KHÔNG truyền `shouldFetchWiFiSSID`: trên iOS `RNCNetInfo.mm` kiểm
    // `if (self.config[@"shouldFetchWiFiSSID"])` mà `@(NO)` vẫn truthy.
    useNativeReachability: true,
  });
}

function handleNetInfoState(state: NetInfoState | null | undefined): void {
  const next = onlineFromNetInfo(state);
  if (next === null) return;
  const prevOs = lastOsOnline;
  lastOsOnline = next;
  if (next === false) {
    setOnlineStatus(false);
    return;
  }
  if (prevOs === false || (prevOs === null && !online)) {
    setOnlineStatus(true);
    reconnectListeners.forEach(fn => fn());
  }
}

function acquireNetInfo(): () => void {
  if (!stopOsListener) {
    configureNetInfoOnce();
    const unsubNet = NetInfo.addEventListener(handleNetInfoState);
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void NetInfo.refresh().catch(() => undefined);
      }
    });
    stopOsListener = () => {
      unsubNet();
      appStateSub.remove();
    };
  }
  refCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && stopOsListener) {
      const cleanup = stopOsListener;
      stopOsListener = null;
      cleanup();
    }
  };
}

export function startNetworkStatus(): () => void {
  return acquireNetInfo();
}

export function onNetworkReconnect(listener: () => void): () => void {
  reconnectListeners.add(listener);
  return () => {
    reconnectListeners.delete(listener);
  };
}

export function setOnlineStatus(next: boolean): void {
  if (online === next) return;
  online = next;
  listeners.forEach(fn => fn());
}

export function isOnlineNow(): boolean {
  return online;
}

/** Chỉ trả true khi hệ điều hành xác nhận mất kết nối (không coi unknown/null là mất mạng). */
export function isOsOffline(): boolean {
  return lastOsOnline === false;
}

export function reportNetworkOutcome(err?: unknown): void {
  if (err === undefined) {
    setOnlineStatus(true);
    return;
  }
  if (err instanceof GatewayRequestError && err.kind === 'offline') {
    setOnlineStatus(false);
  }
}

function subscribeOnline(listener: () => void): () => void {
  const stopNetInfo = acquireNetInfo();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    stopNetInfo();
  };
}

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnlineNow);
}
