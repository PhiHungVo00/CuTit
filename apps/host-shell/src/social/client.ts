import { GatewayRequestError, gatewayBaseUrl } from '@vietlearning/api-client';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { createDefaultStore, createOutbox, createRealtime, createSocialRest, type Outbox } from '@vietlearning/api-client/social';
import type { ChatOutbox, SocialClient } from '@vietlearning/mfe-social';
import { SOCIAL_ENTRY_ENABLED } from './flag';
import { incomingCalls } from './incoming';
import { adaptSocialClient } from './adapter';

const inactive = () => new GatewayRequestError('unauthorized', 'Phiên đã kết thúc', 401, 'signed_out');
const noOutbox: ChatOutbox = {
  enqueue: async () => { throw inactive(); },
  retry: async () => undefined,
  discard: async () => undefined,
  pending: () => [],
  onChange: () => () => undefined,
  onSent: () => () => undefined
};

/** Chỉ các màn nạp lười dùng client này. Outbox thuộc phiên, tải bù tin vẫn do màn trò chuyện thực hiện. */
function createHostSocialClient() {
  const session = getAuthSession();
  const rest = createSocialRest();
  const realtime = createRealtime();
  if (SOCIAL_ENTRY_ENABLED) incomingCalls(realtime);
  const listeners = new Set<() => void>();
  const adapt = (outbox: ChatOutbox) => adaptSocialClient({ rest, realtime, outbox, baseUrl: gatewayBaseUrl });

  let current = { client: adapt(noOutbox), revision: 0 };
  let owner: string | null = null;
  let generation = 0;
  let outbox: Outbox | undefined;

  function changeOwner(next: string | null, renew = false) {
    generation++;
    if (next === owner && !renew) return;
    owner = next;
    outbox?.close();
    realtime.close();
    outbox = undefined;

    if (next) {
      const outboxRest = createSocialRest((rejectedToken) => session.getAccountToken(next, rejectedToken));
      outbox = createOutbox({
        store: createDefaultStore(next),
        lockName: `becutit.social.outbox:${next}`,
        // Lỗi #9 điện thoại thật: navigator.onLine có thể báo mất mạng khi máy chỉ tới được Gateway qua đường khác
        // (adb reverse, mạng nội bộ không ra Internet) => ảnh/tin nằm chờ mãi. WebSocket tới Gateway đang nối = gửi được.
        online: () => navigator.onLine || realtime.state === 'online',
        rest: {
          sendMessage: outboxRest.sendMessage,
          uploadAttachment: outboxRest.uploadAttachment
        }
      });
    }

    const queue = outbox;
    const client = queue ? adapt({
      ...queue,
      async enqueue(input) {
        const item = await queue.enqueue(input);
        void queue.flush();
        return item;
      }
    }) : adapt(noOutbox);
    current = { client, revision: generation };
    for (const notify of listeners) notify();
  }

  session.onUserChange(({ userId, reason }) => {
    if (reason === 'pending-deletion') return;
    changeOwner(reason === 'guest' || reason === 'recovered' ? null : userId, reason === 'password-changed');
  });

  function syncOwner() {
    const observed = ++generation;
    void session.info().then((info) => {
      if (observed === generation) changeOwner(info?.kind === 'account' && !session.blockedReason() ? info.userId : null);
    }, () => undefined);
  }
  syncOwner();

  // Kho dùng chung giữa các tab. Outbox mới dùng Bearer được ràng buộc với tài khoản mới.
  window.addEventListener('storage', (event) => {
    if (event.key === AUTH_STORAGE_KEY || event.key === null) syncOwner();
  });
  const flush = () => { if (outbox) void outbox.flush(); };
  window.addEventListener('online', flush);
  realtime.onState((state) => { if (state === 'online') flush(); });

  return {
    getSnapshot: () => current,
    subscribe(onChange: () => void) {
      listeners.add(onChange);
      return () => { listeners.delete(onChange); };
    }
  };
}

let runtime: ReturnType<typeof createHostSocialClient> | undefined;
export const getSocialSnapshot = () => (runtime ??= createHostSocialClient()).getSnapshot();
export const subscribeSocialClient = (onChange: () => void) => (runtime ??= createHostSocialClient()).subscribe(onChange);
export const getSocialClient = (): SocialClient => getSocialSnapshot().client;
