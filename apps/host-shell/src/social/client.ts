import { GatewayRequestError, gatewayBaseUrl } from '@vietlearning/api-client';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { createDefaultStore, createOutbox, createRealtime, createSocialRest, type Outbox } from '@vietlearning/api-client/social';
import type { ChatOutbox, SocialClient } from '@vietlearning/mfe-social';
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
        online: () => navigator.onLine,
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

  const initial = generation;
  void session.info().then((info) => {
    if (initial === generation && !session.blockedReason()) changeOwner(info?.kind === 'account' ? info.userId : null);
  }, () => undefined);

  // Tab khác có thể thay thông tin phiên lưu trên web, nhưng token trong RAM của tab này vẫn thuộc phiên cũ.
  window.addEventListener('storage', (event) => {
    if ((event.key !== AUTH_STORAGE_KEY && event.key !== null) || !owner) return;
    const previous = owner;
    void session.info().then((info) => {
      if (owner === previous && info?.userId !== previous) changeOwner(null);
    }, () => undefined);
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
