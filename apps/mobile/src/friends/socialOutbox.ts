import { GatewayRequestError } from '@vietlearning/api-client';
import type { SendMessageRequest } from '@vietlearning/contracts/api/chat-social';
import { CHAT_LIMITS } from '@vietlearning/contracts/api/chat-social';
import { socialOutboxStore, type DurableOutboxItem, type ManagedMediaRef } from './socialOutboxStore';

type Store = typeof socialOutboxStore;
type Ack = { id: string; seq: number; createdAt: string };
type Options = {
  owner: string;
  cid: string;
  signal: AbortSignal;
  current(): boolean;
  visible(): boolean;
  allowed(): Promise<boolean>;
  send(request: SendMessageRequest): Promise<Ack>;
  upload(row: DurableOutboxItem): Promise<string>;
  removeMedia(row: DurableOutboxItem & { mediaRef: ManagedMediaRef }): Promise<void>;
  change(items: DurableOutboxItem[]): void;
  sent(row: DurableOutboxItem, ack: Ack): void;
  error(code: string): void;
  store?: Store;
  now?: () => number;
};
const permanent = new Set(['chat_duplicate', 'storage_full', 'attachment_invalid', 'blocked', 'not_a_member', 'peer_unavailable',
  'adult_required', 'age_required', 'age_locked', 'chat_restricted', 'handle_required', 'conversation_not_found', 'forbidden', 'chat_rate']);
const paused = new Set(['unauthorized', 'update-required']);
const waits = [2000, 5000, 15000, 60000];
const flights = new Map<string, Promise<void>>();
const codeOf = (error: unknown) =>
  error instanceof GatewayRequestError ? error.code ?? error.kind : error instanceof Error && error.message === 'outbox_media_unavailable' ? error.message : 'offline';

/**
 * One ordered conversation queue, only while the authenticated owner and chosen
 * conversation remain current. Native migration never constructs this runner.
 */
export function createSocialOutbox(options: Options) {
  const store = options.store ?? socialOutboxStore;
  const now = options.now ?? Date.now;
  const { owner, cid } = options;
  const flightKey = JSON.stringify([owner, cid]);
  let closed = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const live = () => !closed && !options.signal.aborted && options.current();
  const active = () => live() && options.visible();
  const publish = async () => {
    const rows = await store.list(owner, cid);
    if (live()) options.change(rows);
    return rows;
  };
  const cancelTimer = () => { if (timer) clearTimeout(timer); timer = undefined; };
  function later() {
    if (!active() || timer) return;
    const delay = waits[Math.min(retry++, waits.length - 1)];
    timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
  }
  async function fail(row: DurableOutboxItem, e: unknown): Promise<boolean> {
    const code = codeOf(e);
    const status = e instanceof GatewayRequestError ? e.status : undefined;
    const kind = e instanceof GatewayRequestError ? e.kind : undefined;
    const stop = status === 401 || paused.has(kind ?? '');
    const hard = permanent.has(code) || code === 'outbox_media_unavailable' || status === 429 ||
      status !== undefined && status >= 400 && status < 500 && ![408, 425, 429].includes(status);
    if (!live()) return false;
    await store.put(owner, { ...row, attempts: row.attempts + 1, status: hard && !stop ? 'failed' : 'pending', error: code });
    await publish();
    // Permanent failed rows remain visible; later same-conversation rows may proceed.
    if (stop) return false;
    if (!hard) later();
    return hard;
  }
  async function drain() {
    while (active()) {
      const rows = await publish();
      const row = rows.find(item => item.status === 'pending' && !item.requiresConfirmation);
      if (!row || !active()) return;
      let allowed: boolean;
      try { allowed = await options.allowed(); } catch { if (active()) later(); return; }
      if (!allowed || !active()) return;
      // A retry/discard or newer owner-scoped update may have happened while the
      // eligibility request was in flight. Never dispatch a removed row.
      const latest = (await store.list(owner, cid)).find(candidate => candidate.clientMsgId === row.clientMsgId);
      if (!active()) return;
      if (!latest || latest.status !== 'pending' || latest.requiresConfirmation) continue;
      let item = latest;
      try {
        if (item.kind !== 'text' && !item.attachmentId) {
          if (!item.mediaRef) throw new Error('outbox_media_unavailable');
          const attachmentId = await options.upload(item);
          if (!live()) return;
          // Store the upload acknowledgment before sending. A crash/retry retains the same ID.
          item = { ...item, attachmentId, attachmentUploadedAt: now() };
          await store.put(owner, item);
        }
        if (!active()) return;
        const request: SendMessageRequest = item.kind === 'text'
          ? { kind: 'text', body: item.body!, clientMsgId: item.clientMsgId }
          : { kind: item.kind, attachmentId: item.attachmentId!, clientMsgId: item.clientMsgId };
        const ack = await options.send(request);
        if (!live()) return; // leave same ID for idempotent replay by the correct account.
        try {
          await store.remove(owner, cid, item.clientMsgId);
        } catch {
          // Gateway acknowledged real delivery but local cleanup failed; keep pending ID for safe retry.
          if (live()) { options.sent(item, ack); options.error('outbox_storage_failed'); later(); }
          return;
        }
        if (item.mediaRef) {
          try { await options.removeMedia({ ...item, mediaRef: item.mediaRef }); } catch { /* managed owner cleanup remains safe */ }
        }
        if (!live()) return;
        retry = 0;
        options.sent(item, ack);
        await publish();
      } catch (e) {
        if (!live()) return;
        // An uploaded attachment can expire while the app is closed. Re-upload only
        // a verified retained original after the known 1h TTL, not a just-rejected file.
        if (codeOf(e) === 'attachment_invalid' && item.kind !== 'text' && item.mediaRef && item.attachmentId &&
            (item.attachmentUploadedAt === undefined || now() - item.attachmentUploadedAt >= (CHAT_LIMITS.unattachedTtlMs || 3_600_000))) {
          await store.put(owner, { ...item, attachmentId: undefined, attachmentUploadedAt: undefined });
          continue;
        }
        if (!await fail(item, e)) return;
      }
    }
  }
  function flush(): Promise<void> {
    if (!active()) return Promise.resolve();
    const existing = flights.get(flightKey);
    if (existing) return existing.then(() => { if (active() && !timer) return flush(); });
    const own = drain().catch(() => { if (live()) { options.error('outbox_storage_failed'); later(); } }).finally(() => {
      if (flights.get(flightKey) === own) flights.delete(flightKey);
    });
    flights.set(flightKey, own);
    return own;
  }
  options.signal.addEventListener('abort', cancelTimer, { once: true });
  return {
    async load() { if (live()) await publish(); if (active()) void flush(); },
    async enqueue(item: DurableOutboxItem) {
      if (!live() || item.cid !== cid) throw new Error('stale_outbox');
      await store.put(owner, item); // success means actually persisted before first send.
      if (!live()) return;
      await publish();
      cancelTimer(); void flush();
    },
    async retry(clientMsgId: string) {
      if (!live()) return;
      const existing = (await store.list(owner, cid)).find(row => row.clientMsgId === clientMsgId);
      if (!existing || !live()) return;
      await store.put(owner, { ...existing, requiresConfirmation: false, status: 'pending', error: undefined });
      await publish(); cancelTimer(); void flush();
    },
    async discard(clientMsgId: string) {
      if (!live()) return;
      const existing = (await store.list(owner, cid)).find(row => row.clientMsgId === clientMsgId);
      if (!existing || !live()) return;
      await store.remove(owner, cid, clientMsgId);
      if (existing.mediaRef) {
        try { await options.removeMedia({ ...existing, mediaRef: existing.mediaRef }); } catch { /* retain safe private data */ }
      }
      await publish();
    },
    flush,
    close() { closed = true; cancelTimer(); options.signal.removeEventListener('abort', cancelTimer); },
  };
}
