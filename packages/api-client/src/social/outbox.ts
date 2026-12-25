/**
 * Hàng đợi gửi tin offline (dự án 4, spec 5.6 mục 4). Tin soạn lúc mất mạng nằm ở đây (IndexedDB; dự phòng
 * localStorage cho tin chữ) cùng `clientMsgId`; có mạng thì gửi lại ĐÚNG `clientMsgId` ⇒ Gateway trả tin cũ nếu đã nhận
 * (idempotent), nên rớt mạng giữa chừng không bao giờ sinh hai tin.
 *
 * - Gửi tuần tự trong từng cuộc trò chuyện (tin sau không vượt tin trước khi tin trước còn chờ); cuộc khác chạy song song.
 * - Lỗi tạm thời (mất mạng, hết giờ, 5xx, 429): giữ `pending`, tự hẹn gửi lại có lùi, và gửi lại khi socket `online`.
 * - Lỗi vĩnh viễn (bị chặn, không phải thành viên, tệp không hợp lệ…): `failed` + mã, giữ để nút "Gửi lại"/xóa; tin sau vẫn đi.
 * - 401 (đã thử làm mới) hoặc 426: dừng, KHÔNG đánh `failed` (không phải lỗi của tin).
 * - Tệp: tải lên MỘT lần, nhớ `attachmentId`; gửi tin lỗi thì lần sau không tải lại.
 */
import { SendMessageRequestSchema, type SendMessageRequest } from '@vietlearning/contracts/api/chat-social';
import { GatewayRequestError } from '../index.js';
import type { SendMessageResponse } from './rest.js';
import { backoffDelay, type Scheduler } from './ws.js';

export type OutboxKind = 'text' | 'image' | 'voice';
export interface AttachmentMeta {
  durationMs?: number;
  waveform?: number[];
  width?: number;
  height?: number;
}

export interface OutboxItem {
  cid: string;
  clientMsgId: string;
  kind: OutboxKind;
  body?: string;
  /** Giữ tệp đến lúc gửi xong để có thể tải lại nếu đính kèm trên máy chủ hết hạn. */
  blob?: Blob;
  meta?: AttachmentMeta;
  attachmentId?: string;
  attachmentUploadedAt?: number;
  status: 'pending' | 'failed';
  error?: string;
  attempts: number;
  createdAt: number;
  /** Mục hiện chỉ nằm trong RAM vì lần ghi mới nhất thất bại. */
  unsaved?: boolean;
}
export type OutboxInput =
  | { cid: string; clientMsgId: string; kind: 'text'; body: string }
  | { cid: string; clientMsgId: string; kind: 'image' | 'voice'; blob: Blob; meta?: AttachmentMeta };

export interface SentEvent extends SendMessageResponse {
  cid: string;
  clientMsgId: string;
  item: OutboxItem;
}

export interface OutboxStore {
  load(): Promise<OutboxItem[]>;
  /** Có `removed` thì cập nhật các mục đã đổi, giữ mục của tab khác. */
  save(items: OutboxItem[], removed?: string[]): Promise<void>;
}

const STORAGE_KEY = 'becutit.social.outbox';
export const OUTBOX_MAX = 200;

function applyChanges(current: OutboxItem[], items: OutboxItem[], removed?: string[]): OutboxItem[] {
  if (!removed) return items;
  const next = new Map(current.map((item) => [item.clientMsgId, item]));
  for (const item of items) next.set(item.clientMsgId, item);
  for (const id of removed) next.delete(id);
  return [...next.values()];
}

export function createMemoryStore(): OutboxStore {
  let snap: OutboxItem[] = [];
  return {
    load: async () => snap.map((i) => ({ ...i })),
    save: async (items, removed) => {
      snap = applyChanges(snap, items, removed).map((i) => ({ ...i }));
    }
  };
}

interface KVLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** Dự phòng cho tin chữ hoặc tệp đã tải lên. Blob chưa tải được giữ trong RAM và báo trên màn chat. */
export function createLocalStorageStore(ls?: KVLike): OutboxStore {
  const storage = () => ls ?? globalThis.localStorage;
  const key = STORAGE_KEY;
  function read(): OutboxItem[] {
    const raw = storage()?.getItem(key);
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as OutboxItem[]).filter((i) => i && typeof i.clientMsgId === 'string' && typeof i.cid === 'string') : [];
    } catch {
      return [];
    }
  }
  return {
    load: async () => read(),
    async save(items, removed) {
      const values = items.filter((i) => !i.blob || i.attachmentId);
      if (removed && values.length !== items.length) throw new Error('Kho dự phòng chỉ lưu được tin không có Blob');
      const kv = storage();
      if (!kv) throw new Error('Không mở được kho tin chờ');
      const storable = applyChanges(removed ? read() : [], values.map(({ blob: _blob, ...item }) => item), removed);
      if (storable.length) kv.setItem(key, JSON.stringify(storable));
      else kv.removeItem(key);
    }
  };
}

const IDB_NAME = 'becutit-social';
function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('outbox');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
/**
 * Xóa toàn bộ hàng đợi tin chờ gửi trên máy (IndexedDB + dự phòng localStorage), gồm cả tệp ảnh/giọng nói chưa gửi.
 * Gọi khi dữ liệu máy bị xóa (đăng xuất, xóa tài khoản): tin của người dùng cũ không được nằm lại trên máy.
 */
export async function purgeOutboxStorage(): Promise<void> {
  try {
    (globalThis as { localStorage?: KVLike }).localStorage?.removeItem(STORAGE_KEY);
  } catch {
    /* kho bị chặn */
  }
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(IDB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve(); // còn kết nối mở: IndexedDB tự xóa khi kết nối cuối đóng
  });
}

function idbStore(ownerId?: string): OutboxStore {
  const key = ownerId ? `items:${ownerId}` : 'items';
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore, result: (value: T) => void) => void): Promise<T> => {
    const db = await idbOpen();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('outbox', mode);
        let value: T;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error);
        fn(tx.objectStore('outbox'), (result) => { value = result; });
      });
    } finally {
      db.close();
    }
  };
  return {
    load: () => run<OutboxItem[]>('readonly', (s, result) => {
      const req = s.get(key);
      req.onsuccess = () => result(req.result ?? []);
    }),
    save: (items, removed) => run<void>('readwrite', (s) => {
      if (!removed) {
        s.put(items, key);
        return;
      }
      const req = s.get(key);
      req.onsuccess = () => {
        const next = applyChanges(req.result ?? [], items, removed);
        if (next.length) s.put(next, key);
        else s.delete(key);
      };
    })
  };
}

/** Kho tài khoản dùng IndexedDB cho cả chữ và tệp. Luồng cũ giữ kho dự phòng localStorage. */
export function createDefaultStore(ownerId?: string): OutboxStore {
  if (ownerId) return idbStore(ownerId);
  const pick = async (): Promise<OutboxStore> => {
    if (typeof indexedDB !== 'undefined') {
      try {
        const s = idbStore();
        await s.load(); // thử mở
        return s;
      } catch {
        /* rơi xuống localStorage */
      }
    }
    return createLocalStorageStore();
  };
  let impl: Promise<OutboxStore> | undefined;
  const get = () => (impl ??= pick());
  return {
    load: async () => (await get()).load(),
    save: async (items, removed) => (await get()).save(items, removed)
  };
}

export interface OutboxOptions {
  rest: {
    sendMessage(cid: string, req: SendMessageRequest, signal: AbortSignal): Promise<SendMessageResponse>;
    uploadAttachment(cid: string, blob: Blob, media: 'image' | 'voice', signal: AbortSignal, meta?: AttachmentMeta): Promise<{ attachmentId: string }>;
  };
  store?: OutboxStore;
  scheduler?: Scheduler;
  random?: () => number;
  online?: () => boolean;
  lockName?: string;
}

export interface Outbox {
  /** Đã nạp xong từ kho */
  readonly ready: Promise<void>;
  enqueue(input: OutboxInput): Promise<OutboxItem>;
  flush(): Promise<void>;
  retry(clientMsgId: string): Promise<void>;
  discard(clientMsgId: string): Promise<void>;
  close(): void;
  pending(cid?: string): OutboxItem[];
  onChange(cb: () => void): () => void;
  onSent(cb: (e: SentEvent) => void): () => void;
  /** Tự gửi khi socket chuyển sang `online` */
  attach(realtime: { onState(cb: (s: string) => void): () => void }): () => void;
}

/** Mã lỗi luôn là lỗi của chính tin (gửi lại y nguyên cũng vô ích) */
const PERMANENT_CODES = new Set([
  'chat_duplicate',
  'storage_full',
  'attachment_invalid',
  'blocked',
  'not_a_member',
  'peer_unavailable',
  'adult_required',
  'age_required',
  'age_locked',
  'chat_restricted',
  'handle_required',
  'conversation_not_found',
  'forbidden'
]);

type Verdict = 'transient' | 'permanent' | 'halt';
function classify(err: unknown): { verdict: Verdict; code?: string } {
  if (!(err instanceof GatewayRequestError)) return { verdict: 'transient' };
  const { kind, status, code } = err;
  if (kind === 'unauthorized' || status === 401 || kind === 'update-required') return { verdict: 'halt', code };
  if (code && PERMANENT_CODES.has(code)) return { verdict: 'permanent', code };
  if (status !== undefined && status >= 400 && status < 500 && ![408, 425, 429].includes(status)) return { verdict: 'permanent', code: code ?? `http_${status}` };
  if (kind === 'invalid-request') return { verdict: 'permanent', code: code ?? 'invalid_request' };
  return { verdict: 'transient', code }; // offline, timeout, 5xx, 429, contract (gửi lại an toàn nhờ clientMsgId)
}

const defaultScheduler: Scheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now()
};

export function createOutbox(opts: OutboxOptions): Outbox {
  const store = opts.store ?? createDefaultStore();
  const sched = opts.scheduler ?? defaultScheduler;
  const random = opts.random ?? Math.random;
  const online = opts.online ?? (() => true);
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let items: OutboxItem[] = [];
  const changeCbs = new Set<() => void>();
  const sentCbs = new Set<(e: SentEvent) => void>();
  const forgotten = new Set<string>();
  let storeChain: Promise<unknown> = Promise.resolve();
  let running: Promise<void> | null = null;
  let again = false;
  let retryTimer: unknown = null;
  let retryAttempt = 0;
  let clock = 0;

  const fire = (): void => {
    if (signal.aborted) return;
    for (const cb of [...changeCbs]) {
      try {
        cb();
      } catch {
        /* giao diện lỗi không lan ra */
      }
    }
  };

  function useStore<T>(task: () => Promise<T>): Promise<T> {
    const op = storeChain.then(task);
    storeChain = op.catch(() => undefined);
    return op;
  }

  function refresh(): Promise<void> {
    return useStore(async () => {
      if (signal.aborted) return;
      try {
        const loaded = await store.load();
        const volatile = items.filter((item) => item.unsaved);
        items = applyChanges(loaded, volatile, [...forgotten]).sort((a, b) => a.createdAt - b.createdAt);
        clock = Math.max(clock, items.at(-1)?.createdAt ?? 0);
        fire();
      } catch {
        /* Lần ghi sẽ báo rõ lỗi kho nếu vẫn không truy cập được. */
      }
    });
  }
  const ready = refresh();

  /** Chỉ gọi bên trong useStore. Tin chưa lưu vẫn có thể gửi nếu kết nối được. */
  async function write(item: OutboxItem): Promise<void> {
    delete item.unsaved;
    try {
      await store.save([{ ...item }], []);
    } catch {
      item.unsaved = true;
    }
    fire();
  }

  async function remove(id: string): Promise<void> {
    try {
      await store.save([], [id]);
    } catch {
      forgotten.add(id); // nếu mở lại, Gateway vẫn khử trùng theo clientMsgId
    }
    items = items.filter((i) => i.clientMsgId !== id);
    fire();
  }

  function clearRetry(): void {
    if (retryTimer == null) return;
    sched.clearTimeout(retryTimer);
    retryTimer = null;
  }

  function scheduleRetry(): void {
    if (signal.aborted || !online() || retryTimer != null) return;
    const delay = backoffDelay(retryAttempt++, random);
    retryTimer = sched.setTimeout(() => {
      retryTimer = null;
      void flush();
    }, delay);
  }

  /** Xử lý hàng của một cuộc trò chuyện. Trả `true` nếu gặp lỗi tạm thời (cần hẹn gửi lại) */
  async function drainConversation(cid: string): Promise<boolean> {
    while (!signal.aborted && online()) {
      const item = items.find((i) => i.cid === cid && i.status === 'pending');
      if (!item) break;
      try {
        if (item.kind !== 'text' && !item.attachmentId) {
          if (!item.blob) throw new GatewayRequestError('invalid-request', 'Tệp đính kèm không còn', 400, 'attachment_invalid');
          const up = await opts.rest.uploadAttachment(cid, item.blob, item.kind, signal, item.meta);
          if (signal.aborted) return false;
          item.attachmentId = up.attachmentId;
          item.attachmentUploadedAt = sched.now();
          await useStore(() => write(item));
          if (signal.aborted) return false;
        }
        const req: SendMessageRequest =
          item.kind === 'text'
            ? { clientMsgId: item.clientMsgId, kind: 'text', body: item.body ?? '' }
            : { clientMsgId: item.clientMsgId, kind: item.kind, attachmentId: item.attachmentId! };
        const res = await opts.rest.sendMessage(cid, req, signal);
        if (signal.aborted) return false;
        await useStore(() => remove(item.clientMsgId));
        if (signal.aborted) return false;
        const ev: SentEvent = { ...res, cid, clientMsgId: item.clientMsgId, item: { ...item } };
        for (const cb of [...sentCbs]) {
          try {
            cb(ev);
          } catch {
            /* giao diện lỗi không lan ra */
          }
        }
      } catch (err) {
        if (signal.aborted) return false;
        item.attempts++;
        const v = classify(err);
        // Tệp đã tải trước đây có thể đã quá hạn trong lúc app đóng.
        if (v.code === 'attachment_invalid' && item.attachmentId && item.blob) {
          const oldAttachmentId = item.attachmentId;
          delete item.attachmentId;
          // Chỉ tự tải lại tệp cũ. Tệp vừa tải mà Gateway từ chối vẫn hiện lỗi để người dùng xử lý.
          if (item.attachmentUploadedAt === undefined || sched.now() - item.attachmentUploadedAt >= 3_600_000) {
            await useStore(() => write(item));
            continue;
          }
          item.attachmentId = oldAttachmentId;
        }
        if (v.verdict === 'permanent') {
          item.status = 'failed';
          item.error = v.code;
          await useStore(() => write(item));
          continue; // tin sau vẫn đi
        }
        item.error = v.verdict === 'transient' && online() ? v.code ?? 'offline' : undefined;
        await useStore(() => write(item));
        return v.verdict === 'transient'; // halt: dừng, không hẹn giờ
      }
    }
    return false;
  }

  async function runOnce(): Promise<void> {
    if (opts.lockName) await refresh();
    else await ready;
    if (signal.aborted || !online()) return;
    const cids = [...new Set(items.filter((i) => i.status === 'pending').map((i) => i.cid))];
    const results = await Promise.all(cids.map((cid) => drainConversation(cid)));
    if (results.some(Boolean)) scheduleRetry();
    else if (!items.some((i) => i.status === 'pending')) {
      retryAttempt = 0;
      clearRetry();
    }
  }

  async function withDrainLock(action: () => Promise<void>): Promise<void> {
    if (signal.aborted) return;
    const locks = globalThis.navigator?.locks;
    try {
      if (opts.lockName && locks) await locks.request(opts.lockName, { signal }, action);
      else await action();
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  function editPending(action: () => Promise<void>): Promise<void> {
    return withDrainLock(async () => {
      if (opts.lockName) await refresh();
      return useStore(action);
    });
  }

  function flush(): Promise<void> {
    if (signal.aborted || !online()) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await withDrainLock(runOnce);
        } while (again && !signal.aborted);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    ready,
    async enqueue(input) {
      const base = { clientMsgId: input.clientMsgId, kind: input.kind };
      const probe = input.kind === 'text' ? { ...base, body: input.body } : { ...base, attachmentId: input.clientMsgId };
      const ok = SendMessageRequestSchema.safeParse(probe).success && /^[0-9a-f-]{36}$/i.test(input.cid);
      if (!ok || (input.kind !== 'text' && !input.blob)) throw new GatewayRequestError('invalid-request', 'Tin nhắn không hợp lệ');
      return useStore(async () => {
        signal.throwIfAborted();
        const existing = items.find((i) => i.clientMsgId === input.clientMsgId);
        if (existing) return { ...existing };
        if (items.length >= OUTBOX_MAX) throw new GatewayRequestError('invalid-request', 'Hàng đợi gửi đã đầy', undefined, 'outbox_full');
        clock = Math.max(sched.now(), clock + 1);
        const item: OutboxItem = { ...input, status: 'pending', attempts: 0, createdAt: clock };
        items.push(item);
        await write(item);
        return { ...item };
      });
    },
    flush,
    async retry(clientMsgId) {
      await editPending(async () => {
        if (signal.aborted) return;
        const item = items.find((i) => i.clientMsgId === clientMsgId);
        if (!item) return;
        item.status = 'pending';
        delete item.error;
        await write(item);
      });
      await flush();
    },
    discard: (clientMsgId) => editPending(async () => {
      if (!signal.aborted) await remove(clientMsgId);
    }),
    close() {
      lifetime.abort();
      clearRetry();
      changeCbs.clear();
      sentCbs.clear();
    },
    pending: (cid) => signal.aborted ? [] : items.filter((i) => !cid || i.cid === cid).map((i) => ({ ...i })),
    onChange(cb) {
      changeCbs.add(cb);
      return () => changeCbs.delete(cb);
    },
    onSent(cb) {
      sentCbs.add(cb);
      return () => sentCbs.delete(cb);
    },
    attach(realtime) {
      return realtime.onState((s) => {
        if (s === 'online') void flush();
      });
    }
  };
}
