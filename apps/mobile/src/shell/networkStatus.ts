/**
 * Trạng thái mạng nhẹ trong phiên (không cần thêm thư viện native khi
 * `package-lock.json` đang được giữ bởi PR khác). Được cập nhật ngay khi
 * ServiceNotice / đồng bộ / lời gọi Gateway gặp lỗi mạng hoặc thành công.
 */
import { useSyncExternalStore } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';

let online = true;
const listeners = new Set<() => void>();

export function setOnlineStatus(next: boolean): void {
  if (online === next) return;
  online = next;
  listeners.forEach(fn => fn());
}

export function isOnlineNow(): boolean {
  return online;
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

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => online,
  );
}
