import { GatewayRequestError, gatewayBaseUrl } from '@vietlearning/api-client';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { createDefaultStore, createOutbox, createRealtime, createSocialRest, type Outbox } from '@vietlearning/api-client/social';
import type { ChatOutbox, SocialClient } from '@vietlearning/mfe-social';
import { chatAvailability } from './chatAvailability';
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
  const read = rest.getSocialMe;
  const gate = chatAvailability(read, () => realtime.close());
  // Tìm bạn vẫn đọc được điều kiện kết bạn; không bật chat nếu riêng bản dựng đã tắt.
  rest.getSocialMe = SOCIAL_ENTRY_ENABLED ? gate.read : async (signal) => ({ ...(await read(signal)), chatAvailable: false });
  const realtime = createRealtime({
    async canOpen() {
      if (!SOCIAL_ENTRY_ENABLED) return false;
      const me = await gate.read();
      return me.chatAvailable !== false && !me.ineligible;
    }
  });
  if (SOCIAL_ENTRY_ENABLED) incomingCalls(realtime);
  const listeners = new Set<() => void>();
  const adapt = (outbox: ChatOutbox) => adaptSocialClient({ rest, realtime, outbox, baseUrl: gatewayBaseUrl });

  let current = { client: adapt(noOutbox), revision: 0 };
  let owner: string | null = null;
  let generation = 0;
  let outbox: Outbox | undefined;

  function changeOwner(next: string | null, renew = false, initial = false) {
    generation++;
    if (next === owner && !renew) return;
    if (!initial) gate.reset();
    owner = next;
    outbox?.close();
    realtime.close();
    outbox = undefined;

    // Mở mã mời/tìm bạn khi tắt chat không được gửi lại tin nhắn còn xếp hàng.
    if (next && SOCIAL_ENTRY_ENABLED) {
      const outboxRest = createSocialRest((rejectedToken) => session.getAccountToken(next, rejectedToken));
      outbox = createOutbox({
        store: createDefaultStore(next),
        lockName: `becutit.social.outbox:${next}`,
        online: () => navigator.onLine && gate.allowed(),
        rest: {
          sendMessage: (cid, body, signal) => gate.send(signal, (s) => outboxRest.sendMessage(cid, body, s)),
          uploadAttachment: (cid, blob, media, signal, meta) =>
            gate.send(signal, (s) => outboxRest.uploadAttachment(cid, blob, media, s, meta))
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

  function syncOwner(initial = false) {
    const observed = ++generation;
    void session.info().then((info) => {
      if (observed === generation) changeOwner(info?.kind === 'account' && !session.blockedReason() ? info.userId : null, false, initial);
    }, () => undefined);
  }
  syncOwner(true);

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
