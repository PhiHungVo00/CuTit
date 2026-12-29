import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';
import { assertOwnerNotDeleted, isConfirmedOwnerBlocked } from '../auth/ownerDeletionMarker';
import { CHAT_LIMITS } from '@vietlearning/contracts/api/chat-social';

// One private ledger per authenticated account. Never read the legacy unowned key.
export const OUTBOX_PREFIX = 'cutit_rn_social_outbox_v1:';
export const OUTBOX_MAX = 200;
export type OutboxKind = 'text' | 'image' | 'voice';
export type MediaMeta = { durationMs?: number; waveform?: number[]; width?: number; height?: number };
export type ManagedMediaRef = { ref: string; sha256: string; size: number; type: string; name: string };
export type DurableOutboxItem = {
  cid: string;
  clientMsgId: string;
  kind: OutboxKind;
  body?: string;
  meta?: MediaMeta;
  mediaRef?: ManagedMediaRef;
  attachmentId?: string;
  attachmentUploadedAt?: number;
  status: 'pending' | 'failed';
  error?: string;
  attempts: number;
  createdAt: number;
  /** A migrated message must never be sent without explicitly selecting Retry. */
  requiresConfirmation?: boolean;
  legacyStatus?: 'pending' | 'failed';
  legacyError?: string;
};
type Snapshot = { version: 1; ownerId: string; items: DurableOutboxItem[]; tombstones: string[] };
export type LegacySocialOutboxEnvelope = {
  version: 1;
  ownerId: string;
  storeKey: string;
  rows: DurableOutboxItem[];
  retainedUnknownCount: number;
  retainedUnownedCount: number;
};
type KV = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
// Defer the native module until actual runtime storage use; pure migration preparation
// does not initialize auth or even load AsyncStorage.
const nativeKV = (): KV => require('@react-native-async-storage/async-storage').default;
const defaultKV: KV = {
  getItem: key => nativeKV().getItem(key),
  setItem: (key, value) => nativeKV().setItem(key, value),
  removeItem: key => nativeKV().removeItem(key),
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const identifier = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const nonnegative = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const positive = (v: unknown, max: number) => nonnegative(v) && v > 0 && v <= max;
const maxBody = CHAT_LIMITS.bodyMax || 4000;
const imageBytes = CHAT_LIMITS.imageBytes || 2 * 2 ** 20;
const voiceBytes = CHAT_LIMITS.voiceBytes || 3 * 2 ** 20;
const mediaTypes = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  voice: ['audio/webm', 'audio/ogg', 'audio/mp4'],
};
export const validManagedRef = (v: unknown, kind: 'image' | 'voice'): v is ManagedMediaRef =>
  obj(v) && Object.keys(v).every(k => ['ref','sha256','size','type','name'].includes(k)) && typeof v.ref === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(v.ref) &&
  typeof v.sha256 === 'string' && /^[a-f0-9]{64}$/.test(v.sha256) &&
  positive(v.size, kind === 'image' ? imageBytes : voiceBytes) &&
  typeof v.type === 'string' && mediaTypes[kind].includes(v.type) &&
  typeof v.name === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(v.name) && v.name !== '.' && v.name !== '..';

function validMeta(v: unknown): v is MediaMeta {
  if (!obj(v) || Object.keys(v).some(k => !['width', 'height', 'durationMs', 'waveform'].includes(k))) return false;
  return (v.width === undefined || positive(v.width, CHAT_LIMITS.imageMaxEdge || 1280)) &&
    (v.height === undefined || positive(v.height, CHAT_LIMITS.imageMaxEdge || 1280)) &&
    (v.durationMs === undefined || nonnegative(v.durationMs) && v.durationMs <= (CHAT_LIMITS.voiceMs || 120_000)) &&
    (v.waveform === undefined || Array.isArray(v.waveform) && v.waveform.length <= (CHAT_LIMITS.waveformMax || 64) &&
      v.waveform.every(x => nonnegative(x) && x <= 255));
}

function validatedRow(input: unknown, strictWire = false): DurableOutboxItem | undefined {
  if (!obj(input)) return;
  const r = input;
  if (!identifier(r.cid) || !identifier(r.clientMsgId) ||
      strictWire && (!uuid.test(r.cid) || !uuid.test(r.clientMsgId)) ||
      r.kind !== 'text' && r.kind !== 'image' && r.kind !== 'voice' ||
      r.status !== 'pending' && r.status !== 'failed' ||
      !nonnegative(r.attempts) || !nonnegative(r.createdAt) || r.createdAt > 8_640_000_000_000_000 ||
      r.error !== undefined && !identifier(r.error) ||
      r.attachmentId !== undefined && (!identifier(r.attachmentId) || strictWire && !uuid.test(r.attachmentId)) ||
      r.attachmentUploadedAt !== undefined && !nonnegative(r.attachmentUploadedAt) ||
      r.requiresConfirmation !== undefined && typeof r.requiresConfirmation !== 'boolean' ||
      r.legacyStatus !== undefined && !['pending', 'failed'].includes(String(r.legacyStatus)) ||
      r.legacyError !== undefined && !identifier(r.legacyError)) return;
  if (r.kind === 'text') {
    if (typeof r.body !== 'string' || !r.body.trim() || r.body.length > maxBody ||
        r.mediaRef !== undefined || r.attachmentId !== undefined || r.meta !== undefined) return;
  } else {
    const kind = r.kind as 'image' | 'voice';
    if (r.body !== undefined || r.meta !== undefined && !validMeta(r.meta) ||
        r.mediaRef !== undefined && !validManagedRef(r.mediaRef, kind) ||
        !r.mediaRef && !r.attachmentId) return;
  }
  // Drop no unknown data silently: callers must quarantine undeclared legacy rows.
  const fields = ['cid','clientMsgId','kind','body','meta','mediaRef','attachmentId','attachmentUploadedAt','status','error','attempts','createdAt','requiresConfirmation','legacyStatus','legacyError'];
  if (Object.keys(r).some(k => !fields.includes(k))) return;
  return r as DurableOutboxItem;
}

export function socialOutboxKey(owner: string): string {
  if (!identifier(owner)) throw new Error('outbox_owner_required');
  return OUTBOX_PREFIX + encodeURIComponent(owner);
}

const itemKey = (r: Pick<DurableOutboxItem, 'cid' | 'clientMsgId'>) => JSON.stringify([r.cid, r.clientMsgId]);
const empty = (ownerId: string): Snapshot => ({ version: 1, ownerId, items: [], tombstones: [] });

function parse(raw: string | null, owner: string): Snapshot {
  if (raw === null) return empty(owner);
  const p: unknown = JSON.parse(raw);
  // Unknown/corrupt/foreign rows stay on disk; failing is safer than overwriting them.
  if (!obj(p) || Object.keys(p).some(k => !['version','ownerId','items','tombstones'].includes(k)) || p.version !== 1 || p.ownerId !== owner || !Array.isArray(p.items) ||
      p.items.length > OUTBOX_MAX || !Array.isArray(p.tombstones) || p.tombstones.length > OUTBOX_MAX * 4 ||
      p.tombstones.some(t => typeof t !== 'string' || t.length > 300)) throw new Error('outbox_unreadable');
  const items = p.items.map(row => {
    const item = validatedRow(row);
    if (!item) throw new Error('outbox_unreadable');
    return item;
  });
  if (new Set(items.map(itemKey)).size !== items.length) throw new Error('outbox_duplicate');
  return { version: 1, ownerId: owner, items, tombstones: p.tombstones as string[] };
}

const payload = (r: DurableOutboxItem) => JSON.stringify([
  r.kind, r.body, r.createdAt,
  r.mediaRef?.ref, r.mediaRef?.sha256, r.mediaRef?.size, r.mediaRef?.type, r.mediaRef?.name,
  r.meta?.width, r.meta?.height, r.meta?.durationMs, r.meta?.waveform,
  r.kind === 'text' || r.mediaRef ? null : r.attachmentId,
]);

/**
 * Pure preparation for the migration journal, not an import side effect. Native has
 * already verified each deterministic managed reference and exact owner-keyed IDB.
 * The caller may write and verify only this target before committing the auth stage.
 */
export function prepareLegacySocialOutbox(
  envelope: unknown, expectedOwner: string, existingRaw: string | null = null,
): { key: string; value: string; count: number; retainedUnownedCount: number } {
  if (!uuid.test(expectedOwner) || !obj(envelope) || envelope.version !== 1 ||
      envelope.ownerId !== expectedOwner || envelope.storeKey !== `items:${expectedOwner}` ||
      envelope.retainedUnknownCount !== 0 || !nonnegative(envelope.retainedUnownedCount) ||
      !Array.isArray(envelope.rows) || envelope.rows.length > OUTBOX_MAX) throw new Error('legacy_outbox_unresolved');
  const snapshot = parse(existingRaw, expectedOwner);
  const known = new Map(snapshot.items.map(row => [itemKey(row), row]));
  const seen = new Set<string>();
  for (const raw of envelope.rows) {
    const row = validatedRow(raw, true);
    if (!row || row.requiresConfirmation !== undefined || row.legacyStatus !== undefined || row.legacyError !== undefined) throw new Error('legacy_outbox_unresolved');
    const k = itemKey(row);
    if (seen.has(k)) throw new Error('legacy_outbox_duplicate');
    seen.add(k);
    // Acknowledged/discarded rows must not reappear if migration is retried.
    if (snapshot.tombstones.includes(k)) continue;
    const prior = known.get(k);
    if (prior) {
      if (payload(prior) !== payload(row)) throw new Error('legacy_outbox_conflict');
      continue;
    }
    known.set(k, { ...row, legacyStatus: row.status, ...(row.error ? { legacyError: row.error } : {}), status: 'failed', error: 'legacy_review_required', requiresConfirmation: true });
  }
  if (known.size > OUTBOX_MAX) throw new Error('outbox_full');
  const next = { ...snapshot, items: [...known.values()].sort((a, b) => a.createdAt - b.createdAt) };
  return { key: socialOutboxKey(expectedOwner), value: JSON.stringify(next), count: next.items.length, retainedUnownedCount: envelope.retainedUnownedCount };
}

/** Serialized read/modify/write avoids one conversation overwriting another. */
export function createSocialOutboxStore(kv: KV = defaultKV) {
  let chain: Promise<unknown> = Promise.resolve();
  let mutationGeneration = 0;
  // Update-only evidence: compare the exact latest requested bytes, even if a
  // storage bridge acknowledged a no-op. Never change existing send semantics.
  const updateExpected = new Map<string, string | null>();
  const updateHash = (raw:string|null) => raw===null?null:bytesToHex(sha256(Buffer.from(raw,'utf8')));
  const updateWriteFailed = new Set<string>();
  const run = <T>(fn: () => Promise<T>): Promise<T> => {
    const task = chain.then(fn, fn);
    chain = task.catch(() => undefined);
    return task;
  };
  const exactLoad = async (owner: string) => parse(await kv.getItem(socialOutboxKey(owner)), owner);
  const load = async (owner:string) => {await assertOwnerNotDeleted(kv,owner);return exactLoad(owner);};
  const save = async (owner: string, snapshot: Snapshot) => {
    const raw = JSON.stringify(snapshot);
    updateExpected.set(owner,updateHash(raw));
    try { await kv.setItem(socialOutboxKey(owner),raw); updateWriteFailed.delete(owner); }
    catch(error) { updateWriteFailed.add(owner); throw error; }
  };
  return {
    list: (owner: string, cid?: string) => run(async () => {
      const snapshot = await load(owner);
      return snapshot.items.filter(r => !cid || r.cid === cid).sort((a,b) => a.createdAt - b.createdAt);
    }),
    put: (owner: string, row: DurableOutboxItem) => {
      mutationGeneration++;
      return run(async () => {
      if (!validatedRow(row)) throw new Error('outbox_invalid');
      const snapshot = await load(owner);
      const id = itemKey(row);
      if (snapshot.tombstones.includes(id)) throw new Error('outbox_removed');
      const old = snapshot.items.find(r => itemKey(r) === id);
      if (old && payload(old) !== payload(row)) throw new Error('outbox_conflict');
      if (!old && snapshot.items.length >= OUTBOX_MAX) throw new Error('outbox_full');
      await save(owner, { ...snapshot, items: [...snapshot.items.filter(r => itemKey(r) !== id), row] });
      });
    },
    remove: (owner: string, cid: string, clientMsgId: string) => {
      mutationGeneration++;
      return run(async () => {
      const snapshot = await load(owner);
      const k = itemKey({ cid, clientMsgId });
      const tombstones = [...new Set([...snapshot.tombstones, k])].slice(-OUTBOX_MAX * 4);
      await save(owner, { ...snapshot, items: snapshot.items.filter(r => itemKey(r) !== k), tombstones });
      });
    },
    /** Read-only at the end of the current owner ledger chain. Managed media
     * proof is delegated to the existing native checksum/owner verifier; no
     * body, path or media bytes escape this proof. */
    updateProof: (owner:string, verifyMedia:(cid:string,id:string,ref:ManagedMediaRef)=>Promise<unknown>) => run(async()=>{
      const generation=mutationGeneration, key=socialOutboxKey(owner);
      const current=()=>mutationGeneration===generation&&!updateWriteFailed.has(owner)&&!isConfirmedOwnerBlocked(owner);
      try{
        await assertOwnerNotDeleted(kv,owner);
        const raw=await kv.getItem(key),snapshot=parse(raw,owner);
        if(!current()||(updateExpected.has(owner)&&updateExpected.get(owner)!==updateHash(raw)))return null;
        for(const row of snapshot.items)if(row.mediaRef)await verifyMedia(row.cid,row.clientMsgId,row.mediaRef);
        await assertOwnerNotDeleted(kv,owner);
        if(await kv.getItem(key)!==raw||!current())return null;
        return current;
      }catch{return null;}
    }),
    /** Explicit account cleanup only, never invoked just by leaving a conversation. */
    hasManagedMedia: (owner:string) => run(async()=> (await exactLoad(owner)).items.some(row=>Boolean(row.mediaRef))),
    clearOwner: (owner:string) => {
      mutationGeneration++;
      return run(async()=>{
      // Do not delete a corrupt/foreign ledger that merely occupies this key.
      await exactLoad(owner);
      const key=socialOutboxKey(owner);updateExpected.set(owner,null);
      try{
        await kv.removeItem(key);
        if(await kv.getItem(key)!==null)throw new Error('outbox_cleanup_incomplete');
        updateWriteFailed.delete(owner);updateExpected.delete(owner);
      }catch(error){updateWriteFailed.add(owner);throw error;}
      });
    },
  };
}
export const socialOutboxStore = createSocialOutboxStore();
