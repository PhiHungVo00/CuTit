import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  ContentAudioEntry, ContentAudioQuery, ContentAudioSynthesize, ContentAudioUpload
} from '@vietlearning/contracts/api';
import type { TtsProvider } from '../../providers/tts.js';
import { maskContacts } from '../../lib/logRedact.js';
import { syllables } from '../assessment/text.js';
import { schema, type Db } from '../../db/client.js';
import { insertAdminAudit, withAdminAudit, type AdminAuditEntry, type Tx } from '../admin/audit.js';
import { BlobError, type BlobStore } from '../blob/BlobStore.js';
import { CONTENT_LIMITS, contentBytesRemaining, lockContentStorage } from './limits.js';
import { lockReleases } from './repo.js';
import { WorkflowError } from './workflow.js';

const { contentAudio, adminAuditLog, contentReleases } = schema;
type AudioRow = typeof contentAudio.$inferSelect;
type Staff = Pick<AdminAuditEntry, 'actorKind' | 'ipHash' | 'userAgent'> & { actorUserId: string };

export function validateAudioWav(data: Buffer): void {
  const invalid = () => new BlobError(415, 'invalid_wav', 'Tệp âm thanh phải là WAV PCM hợp lệ');
  if (data.length < 44 || data.toString('ascii', 0, 4) !== 'RIFF' ||
      data.toString('ascii', 8, 12) !== 'WAVE' || data.readUInt32LE(4) !== data.length - 8) throw invalid();

  let format: { frameBytes: number; byteRate: number } | undefined;
  let sampleBytes = 0;
  let end = 12;
  while (end + 8 <= data.length) {
    const tag = data.toString('latin1', end, end + 4);
    const size = data.readUInt32LE(end + 4);
    const start = end + 8;
    end = start + size + (size % 2);
    if (end > data.length) throw invalid();
    if (tag === 'fmt ') {
      if (format || size < 16 || data.readUInt16LE(start) !== 1) throw invalid();
      const channels = data.readUInt16LE(start + 2);
      const rate = data.readUInt32LE(start + 4);
      const bits = data.readUInt16LE(start + 14);
      const frameBytes = channels * bits / 8;
      const byteRate = rate * frameBytes;
      if (!channels || !rate || ![8, 16, 24, 32].includes(bits) ||
          data.readUInt16LE(start + 12) !== frameBytes || data.readUInt32LE(start + 8) !== byteRate) throw invalid();
      format = { frameBytes, byteRate };
    } else if (tag === 'data') {
      if (!format || sampleBytes || !size || size % format.frameBytes) throw invalid();
      sampleBytes = size;
    }
  }
  if (!format || !sampleBytes || end !== data.length) throw invalid();
  if (sampleBytes > format.byteRate * CONTENT_LIMITS.audioSeconds) {
    throw new BlobError(422, 'too_long', 'Âm thanh dài hơn 15 giây');
  }
}

function collectAudioMapKeys(audioMap: unknown, target: Set<string>): void {
  if (!audioMap || typeof audioMap !== 'object') return;
  for (const pack of Object.values(audioMap)) {
    if (!pack || typeof pack !== 'object') continue;
    for (const value of Object.values(pack)) {
      if (typeof value === 'string') target.add(value);
    }
  }
}

/** Tập sha256 đang nằm trong `audio_map` của bất kỳ bản phát hành nào (đọc trực tiếp DB, không dùng cache). */
export async function releasedAudioMapKeys(db: Db | Tx, keys?: readonly string[]): Promise<Set<string>> {
  if (keys && keys.length === 0) return new Set();
  const wanted = keys ? new Set(keys) : undefined;
  const rows = await db.select({ audioMap: contentReleases.audioMap }).from(contentReleases);
  const found = new Set<string>();
  for (const row of rows) {
    if (!wanted) {
      collectAudioMapKeys(row.audioMap, found);
    } else {
      const temp = new Set<string>();
      collectAudioMapKeys(row.audioMap, temp);
      for (const k of wanted) if (temp.has(k)) found.add(k);
    }
  }
  return found;
}

const isDeletableStatus = (status: AudioRow['status']) => status !== 'approved' && status !== 'superseded';

function toEntry(
  row: AudioRow,
  viewer: string,
  rejectReason: string | null = null,
  opts: { mayReview?: boolean; releasedKeys?: ReadonlySet<string> } = {},
): ContentAudioEntry {
  const canDelete = opts.mayReview === true && isDeletableStatus(row.status) && !opts.releasedKeys?.has(row.sha256);
  return {
    id: row.id, text: row.text, dialect: row.dialect, key: row.sha256, status: row.status, origin: row.origin,
    createdAt: row.createdAt.toISOString(), needsHuman: row.needsHuman,
    canReview: row.status === 'in_review' && row.editedBy !== viewer,
    canDelete,
    rejectReason
  };
}

export async function listAudio(db: Db, query: ContentAudioQuery, viewer: string, mayReview = false) {
  const rows = await db.select().from(contentAudio)
    .where(and(eq(contentAudio.text, query.text), eq(contentAudio.dialect, query.dialect)))
    .orderBy(desc(contentAudio.createdAt), desc(contentAudio.id));
  const rejected = rows.filter((row) => row.status === 'rejected').map((row) => row.id);
  const [audits, releasedKeys] = await Promise.all([
    rejected.length ? db.select({ id: adminAuditLog.targetId, meta: adminAuditLog.meta }).from(adminAuditLog)
      .where(and(eq(adminAuditLog.action, 'content.audio_reject'), inArray(adminAuditLog.targetId, rejected))) : [],
    mayReview ? releasedAudioMapKeys(db, rows.map((row) => row.sha256)) : new Set<string>(),
  ]);
  const reasons = new Map(audits.map(({ id, meta }) => [id, (meta as { reason?: string }).reason ?? null]));
  return rows.map((row) => toEntry(row, viewer, reasons.get(row.id) ?? null, { mayReview, releasedKeys }));
}

export async function uploadAudio(
  db: Db, blob: BlobStore, data: Buffer, input: ContentAudioUpload, capBytes: number, now: Date, staff: Staff
) {
  return db.transaction((tx) => saveAudioUpload(tx, blob, data, input, capBytes, now, staff));
}

async function storeAudio(tx: Tx, blob: BlobStore, data: Buffer, capBytes: number) {
  validateAudioWav(data);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const blobKey = `content/audio/${sha256}.wav`;
  await lockContentStorage(tx);
  if (!(await blob.exists(blobKey))) {
    if (data.length > await contentBytesRemaining(blob, capBytes)) {
      throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
    }
    await blob.put(blobKey, Readable.from([data]), { contentType: 'audio/wav', maxBytes: CONTENT_LIMITS.audioBytes });
  }
  return { sha256, blobKey };
}

/**
 * Nút "Tạo âm thanh" (Task 14 làm lại, 2026-12-13): Gateway gọi `tts.synthesize` (năng lực trừu tượng,
 * nguồn chọn bằng `TTS_PROVIDER`) rồi lưu bản chờ duyệt nguồn `worker`
 * với `editedBy` là người bấm, nên người đó không tự duyệt được bản của mình (như tệp tải lên). Tiếng một âm tiết và miền Trung luôn `needsHuman` (luật D9).
 */
export async function synthesizeAudio(
  db: Db, blob: BlobStore, tts: TtsProvider, input: ContentAudioSynthesize, capBytes: number, now: Date, staff: Staff
) {
  // Kho đã đầy thì báo ngay, khỏi tốn một lượt gọi dịch vụ đọc (storeAudio vẫn kiểm lại trong khóa).
  if (await blob.totalBytes('content/') >= capBytes) throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
  const { wav } = await tts.synthesize({ text: input.text, dialect: input.dialect });
  const data = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
  const needsHuman = input.dialect === 'central' || syllables(input.text).length <= 1;
  return db.transaction(async (tx) => {
    const { sha256, blobKey } = await storeAudio(tx, blob, data, capBytes);
    const [row] = await tx.insert(contentAudio).values({
      text: input.text, dialect: input.dialect, blobKey, sha256, status: 'in_review', origin: 'worker',
      editedBy: staff.actorUserId, needsHuman, createdAt: now,
    }).returning();
    await insertAdminAudit(tx, {
      ...staff, action: 'content.audio_synthesize', targetType: 'content_audio', targetId: row!.id, meta: { provider: tts.name },
    });
    return toEntry(row!, staff.actorUserId);
  });
}

export async function saveAudioUpload(
  tx: Tx, blob: BlobStore, data: Buffer, input: ContentAudioUpload, capBytes: number, now: Date, staff: Staff
) {
  const id = randomUUID();
  const { sha256, blobKey } = await storeAudio(tx, blob, data, capBytes);
  const [row] = await tx.insert(contentAudio).values({
    ...input, id, blobKey, sha256, status: 'in_review', editedBy: staff.actorUserId, createdAt: now,
  }).returning();
  await insertAdminAudit(tx, { ...staff, action: 'content.audio_upload', targetType: 'content_audio', targetId: id });
  return toEntry(row, staff.actorUserId);
}

export async function reviewAudio(db: Db, id: string, decision: 'approve' | 'reject', staff: Staff, reason?: string, selfReview = false) {
  const auditReason = reason ? maskContacts(reason) : undefined;
  const row = await withAdminAudit(db, {
    ...staff, action: decision === 'approve' ? 'content.audio_approve' : 'content.audio_reject',
    targetType: 'content_audio', targetId: id, meta: auditReason ? { reason: auditReason } : undefined
  }, async (tx) => {
    // Two approvals for the same text must supersede in order, including the first approval.
    await tx.execute(sql`lock table ${contentAudio} in share row exclusive mode`);
    const [current] = await tx.select().from(contentAudio).where(eq(contentAudio.id, id));
    if (!current) throw new WorkflowError(404, 'not_found');
    if (current.status !== 'in_review') throw new WorkflowError(409, 'bad_state');
    if (!selfReview && current.editedBy === staff.actorUserId) throw new WorkflowError(403, 'self_review');
    if (decision === 'approve') {
      await tx.update(contentAudio).set({ status: 'superseded' }).where(and(
        eq(contentAudio.text, current.text), eq(contentAudio.dialect, current.dialect), eq(contentAudio.status, 'approved')
      ));
    }
    const [updated] = await tx.update(contentAudio).set({
      status: decision === 'approve' ? 'approved' : 'rejected', reviewedBy: staff.actorUserId
    }).where(eq(contentAudio.id, id)).returning();
    return updated;
  });
  return toEntry(row, staff.actorUserId, auditReason ?? null);
}

/**
 * Xóa cứng bản tiếng chưa duyệt (`draft`, `in_review`, `rejected`) và KHÔNG nằm trong `audio_map` của bất kỳ bản phát hành nào.
 * Ghi nhật ký `content.audio_delete` cùng transaction; chỉ xóa tệp trong BlobStore sau commit khi không còn bản nào dùng chung khóa.
 */
export async function deleteAudio(db: Db, blob: BlobStore, id: string, staff: Staff) {
  const removed = await db.transaction(async (tx) => {
    // Cùng thứ tự khóa với workflow/publish: khóa releases trước rồi mới khóa content_audio.
    await lockReleases(tx);
    await tx.execute(sql`lock table ${contentAudio} in share row exclusive mode`);
    const [current] = await tx.select().from(contentAudio).where(eq(contentAudio.id, id));
    if (!current) throw new WorkflowError(404, 'not_found');
    if (!isDeletableStatus(current.status)) throw new WorkflowError(409, 'bad_state');
    const inMap = await releasedAudioMapKeys(tx, [current.sha256]);
    if (inMap.has(current.sha256)) throw new WorkflowError(409, 'in_use');
    await tx.delete(contentAudio).where(eq(contentAudio.id, id));
    await insertAdminAudit(tx, {
      ...staff,
      action: 'content.audio_delete',
      targetType: 'content_audio',
      targetId: id,
      meta: {
        text: maskContacts(current.text),
        dialect: current.dialect,
        status: current.status,
        origin: current.origin,
        key: current.sha256,
      },
    });
    const [otherRef] = await tx
      .select({ id: contentAudio.id })
      .from(contentAudio)
      .where(eq(contentAudio.blobKey, current.blobKey))
      .limit(1);
    return { blobKey: otherRef ? null : current.blobKey };
  });
  if (removed.blobKey) {
    try {
      await blob.delete(removed.blobKey);
    } catch (err) {
      console.warn('Failed to delete unused content audio blob:', err instanceof Error ? err.name : 'unknown');
    }
  }
  return { removed: true as const };
}
