import { useSyncExternalStore } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import type { SocialRest } from '@vietlearning/api-client/social';
import { SOCIAL_ENTRY_ENABLED } from './flag';

// Chỉ trong các chunk lười. Không lưu trạng thái máy chủ hay điều kiện cá nhân xuống đĩa.
let available = true;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const snapshot = () => available;
export function useChatEnabled() {
  const allowed = useSyncExternalStore(subscribe, snapshot);
  return SOCIAL_ENTRY_ENABLED && allowed;
}

type Read = SocialRest['getSocialMe'];
const stopped = () => new GatewayRequestError('unavailable', 'Chat chưa mở', 404, 'chat_unavailable');

/** Dùng chung một yêu cầu đang chạy; không tái dùng kết quả ON khi quay lại app hoặc trước lần nối mới. */
export function chatAvailability(fetchMe: Read, stop: () => void) {
  let pending: ReturnType<Read> | undefined;
  let epoch = 0;
  let retryAt = 0;
  let lastError: unknown;
  let writes = new AbortController();

  function read(): ReturnType<Read> {
    if (pending) return pending;
    if (Date.now() < retryAt) return Promise.reject(lastError);
    const mine = epoch;
    pending = fetchMe().then((me) => {
      if (mine !== epoch) throw new DOMException('Session changed', 'AbortError');
      // Gateway cũ thiếu trường: giữ hành vi cũ, nhưng không ghi đè một lệnh dừng tường minh.
      const enabled = me.chatAvailable ?? available;
      if (enabled !== available) {
        available = enabled;
        if (!available) {
          writes.abort();
          stop();
        } else writes = new AbortController();
        for (const notify of listeners) notify();
      }
      return available ? me : { ...me, chatAvailable: false };
    }, (err: unknown) => {
      if (mine === epoch) {
        retryAt = Date.now() + 3000;
        lastError = err;
      }
      throw err;
    }).finally(() => { if (mine === epoch) pending = undefined; });
    return pending;
  }

  // Giữ tin và clientMsgId. Nếu tắt giữa lúc gửi, 404 chuyển sang trạng thái cần bấm thử lại.
  async function send<T>(signal: AbortSignal, run: (s: AbortSignal) => Promise<T>) {
    const lease = writes.signal;
    const op = new AbortController();
    const abort = () => op.abort();
    const sources = [signal, lease];
    for (const source of sources) source.addEventListener('abort', abort);
    try {
      if (!available || lease.aborted) throw stopped();
      const me = await read();
      if (me.ineligible || lease.aborted || signal.aborted) throw stopped();
      return await run(op.signal);
    } catch (err) {
      if (lease.aborted) throw stopped();
      throw err;
    } finally {
      for (const source of sources) source.removeEventListener('abort', abort);
    }
  }

  return {
    read, send,
    allowed: () => available,
    reset() {
      ++epoch;
      pending = undefined;
      retryAt = 0;
      lastError = undefined;
      writes.abort();
      writes = new AbortController();
    }
  };
}
