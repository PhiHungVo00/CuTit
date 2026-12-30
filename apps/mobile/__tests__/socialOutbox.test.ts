import { createSocialOutboxStore, prepareLegacySocialOutbox, socialOutboxKey, socialOutboxStore, type DurableOutboxItem, type ManagedMediaRef } from '../src/friends/socialOutboxStore';
import { createSocialOutbox } from '../src/friends/socialOutbox';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStorage.set(key, value); },
    removeItem: async (key: string) => { mockStorage.delete(key); },
  },
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const CID = '33333333-3333-4333-8333-333333333333';
const ID = '44444444-4444-4444-8444-444444444444';
const ID2 = '55555555-5555-4555-8555-555555555555';
const ref: ManagedMediaRef = { ref: 'owner-file-1', sha256: 'a'.repeat(64), size: 32, type: 'image/jpeg', name: 'safe.jpg' };
const textRow = (body = 'Tin thật', id = ID): DurableOutboxItem =>
  ({ cid: CID, clientMsgId: id, kind: 'text', body, attempts: 0, status: 'pending', createdAt: 1798430400000 });
const mediaRow = (): DurableOutboxItem =>
  ({ cid: CID, clientMsgId: ID2, kind: 'image', mediaRef: ref, meta: { width: 1, height: 1 }, attempts: 0, status: 'pending', createdAt: 1798430400001 });
function memoryKV(map = new Map<string, string>()) {
  return {
    getItem: async (k: string) => map.get(k) ?? null,
    setItem: async (k: string, v: string) => { map.set(k, v); },
    removeItem: async (k: string) => { map.delete(k); },
  };
}
const flush = async () => { await new Promise<void>(resolve => setImmediate(resolve)); };
beforeEach(() => mockStorage.clear());

test('default RN AsyncStorage durable text persists and returns exact ID', async () => {
  await socialOutboxStore.put('u1', { ...textRow(), cid: 'c1' });
  expect(await socialOutboxStore.list('u1', 'c1')).toEqual([{ ...textRow(), cid: 'c1' }]);
});

test('legacy owner envelope is pure, exact timestamps/IDs/payload kept, unowned retained but never imported', () => {
  const rows = [textRow(), mediaRow()];
  const envelope = { version: 1, ownerId: A, storeKey: 'items:' + A, rows, retainedUnknownCount: 0, retainedUnownedCount: 2 };
  const prepared = prepareLegacySocialOutbox(envelope, A);
  expect(prepared.key).toBe(socialOutboxKey(A));
  const saved = JSON.parse(prepared.value);
  expect(saved.items).toEqual(rows.map(r => ({ ...r, legacyStatus: 'pending', status: 'failed', error: 'legacy_review_required', requiresConfirmation: true })));
  expect(mockStorage.size).toBe(0);
  expect(prepareLegacySocialOutbox(envelope, A, prepared.value).value).toBe(prepared.value);
  expect(() => prepareLegacySocialOutbox(envelope, B)).toThrow('legacy_outbox_unresolved');
  expect(() => prepareLegacySocialOutbox({ ...envelope, storeKey: 'items' }, A)).toThrow('legacy_outbox_unresolved');
  expect(() => prepareLegacySocialOutbox({ ...envelope, retainedUnknownCount: 1 }, A)).toThrow('legacy_outbox_unresolved');
  expect(() => prepareLegacySocialOutbox({ ...envelope, rows: [{ ...mediaRow(), mediaRef: { ...ref, ref: '../private' } }] }, A)).toThrow('legacy_outbox_unresolved');
  expect(() => prepareLegacySocialOutbox({ ...envelope, rows: [textRow('different')] }, A, prepared.value)).toThrow('legacy_outbox_conflict');
  expect(() => prepareLegacySocialOutbox({ ...envelope, rows: [{ ...mediaRow(), mediaRef: undefined }] }, A)).toThrow('legacy_outbox_unresolved');
  const oldFailed = { ...textRow(), status: 'failed', error: 'chat_rate' };
  expect(JSON.parse(prepareLegacySocialOutbox({ ...envelope, rows: [oldFailed] }, A).value).items).toEqual([{ ...oldFailed, error: 'legacy_review_required', legacyError: 'chat_rate', legacyStatus: 'failed', requiresConfirmation: true }]);
});

test('reloaded store retains exact account/cid/media and isolates other owners; ack/discard tombstone prevents reimport', async () => {
  const map = new Map<string, string>();
  const store = createSocialOutboxStore(memoryKV(map));
  await store.put(A, textRow());
  await store.put(A, mediaRow());
  await store.put(B, textRow('Tin khác'));
  const reopened = createSocialOutboxStore(memoryKV(map));
  expect(await reopened.list(A, CID)).toEqual([textRow(), mediaRow()]);
  expect(await reopened.list(B, CID)).toEqual([textRow('Tin khác')]);
  await reopened.remove(A, CID, ID);
  const prepared = prepareLegacySocialOutbox({
    version: 1, ownerId: A, storeKey: 'items:' + A, rows: [textRow()], retainedUnknownCount: 0, retainedUnownedCount: 0,
  }, A, map.get(socialOutboxKey(A))!);
  expect(JSON.parse(prepared.value).items).toEqual([mediaRow()]);
  await expect(reopened.put(A, textRow())).rejects.toThrow('outbox_removed');
  await reopened.clearOwner(A);
  expect(await reopened.list(A)).toEqual([]);
  expect(await reopened.list(B)).toEqual([textRow('Tin khác')]);
});

test('migration load never sends recovered rows; explicit retry of exact same owner delivers original ID and verified media upload once', async () => {
  const envelope = { version: 1, ownerId: A, storeKey: 'items:' + A, rows: [mediaRow()], retainedUnknownCount: 0, retainedUnownedCount: 0 };
  const prepared = prepareLegacySocialOutbox(envelope, A);
  const map = new Map([[prepared.key, prepared.value]]);
  const store = createSocialOutboxStore(memoryKV(map));
  const controller = new AbortController();
  let enabled = true;
  const sent = jest.fn(async (_request: unknown) => ({ id: 'real-ack', seq: 1, createdAt: '2026-12-27T00:00:00Z' }));
  const uploaded = jest.fn(async () => 'attachment-id');
  const removed = jest.fn(async () => undefined);
  const runner = createSocialOutbox({
    owner: A, cid: CID, signal: controller.signal, current: () => enabled, visible: () => true,
    allowed: async () => true, send: sent, upload: uploaded, removeMedia: removed,
    change: () => undefined, sent: () => undefined, error: () => undefined, store,
  });
  await runner.load(); await flush();
  expect(sent).not.toHaveBeenCalled(); expect(uploaded).not.toHaveBeenCalled();
  enabled = false; await runner.retry(ID2); await flush();
  expect(sent).not.toHaveBeenCalled();
  enabled = true; await runner.retry(ID2); await flush();
  expect(uploaded).toHaveBeenCalledTimes(1);
  expect(sent).toHaveBeenCalledWith({ kind: 'image', clientMsgId: ID2, attachmentId: 'attachment-id' });
  expect(removed).toHaveBeenCalledTimes(1);
  expect(await store.list(A)).toEqual([]);
  runner.close();
});

test('late ack after owner invalidation preserves ledger, same ID replay clears once and never leaks to other owner', async () => {
  const map = new Map<string, string>();
  const store = createSocialOutboxStore(memoryKV(map));
  const first = new AbortController();
  let resolve!: (ack: {id:string;seq:number;createdAt:string}) => void;
  const send = jest.fn(() => new Promise<{id:string;seq:number;createdAt:string}>(r => { resolve = r; }));
  const ack = { id: 'idempotent-ack', seq: 7, createdAt: '2026-12-27T00:00:00Z' };
  const publish = jest.fn();
  const old = createSocialOutbox({
    owner: A, cid: CID, signal: first.signal, current: () => !first.signal.aborted, visible: () => true,
    allowed: async () => true, send, upload: async () => { throw Error('not media'); }, removeMedia: async () => undefined,
    change: () => undefined, sent: publish, error: () => undefined, store,
  });
  await old.enqueue(textRow()); await flush();
  expect(send).toHaveBeenCalledWith({kind:'text',body:'Tin thật',clientMsgId:ID});
  first.abort(); old.close(); resolve(ack); await flush();
  expect(publish).not.toHaveBeenCalled(); expect(await store.list(A)).toEqual([textRow()]);
  expect(await store.list(B)).toEqual([]);
  const replay = jest.fn(async () => ack);
  const nextController = new AbortController();
  const next = createSocialOutbox({
    owner: A, cid: CID, signal: nextController.signal, current: () => true, visible: () => true,
    allowed: async () => true, send: replay, upload: async () => '', removeMedia: async () => undefined,
    change: () => undefined, sent: publish, error: () => undefined, store: createSocialOutboxStore(memoryKV(map)),
  });
  await next.load(); await flush();
  expect(replay).toHaveBeenCalledTimes(1);
  expect(replay).toHaveBeenCalledWith({kind:'text',body:'Tin thật',clientMsgId:ID});
  expect(publish).toHaveBeenCalledTimes(1);
  expect(await store.list(A)).toEqual([]);
  next.close();
});
