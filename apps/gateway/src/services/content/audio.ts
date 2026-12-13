import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { getCourse, speakableTexts } from '@vietlearning/content';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  ContentAudioEntry, ContentAudioQuery, ContentAudioQueue, ContentAudioSynthesize, ContentAudioUpload
} from '@vietlearning/contracts/api';
import type { TtsProvider } from '../../providers/tts.js';
import { syllables } from '../assessment/text.js';
import { schema, type Db } from '../../db/client.js';
import { insertAdminAudit, withAdminAudit, type AdminAuditEntry, type Tx } from '../admin/audit.js';
import { BlobError, type BlobStore } from '../blob/BlobStore.js';
import { CONTENT_LIMITS } from './limits.js';
import { WorkflowError } from './workflow.js';

const { contentAudio, contentJobs, adminAuditLog } = schema;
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

function toEntry(row: AudioRow, viewer: string, rejectReason: string | null = null): ContentAudioEntry {
  return {
    id: row.id, text: row.text, dialect: row.dialect, key: row.sha256, status: row.status, origin: row.origin,
    createdAt: row.createdAt.toISOString(), needsHuman: row.needsHuman,
    canReview: row.status === 'in_review' && row.editedBy !== viewer, rejectReason
  };
}

export async function listAudio(db: Db, query: ContentAudioQuery, viewer: string) {
  const rows = await db.select().from(contentAudio)
    .where(and(eq(contentAudio.text, query.text), eq(contentAudio.dialect, query.dialect)))
    .orderBy(desc(contentAudio.createdAt), desc(contentAudio.id));
  const rejected = rows.filter((row) => row.status === 'rejected').map((row) => row.id);
  const audits = rejected.length ? await db.select({ id: adminAuditLog.targetId, meta: adminAuditLog.meta }).from(adminAuditLog)
    .where(and(eq(adminAuditLog.action, 'content.audio_reject'), inArray(adminAuditLog.targetId, rejected))) : [];
  const reasons = new Map(audits.map(({ id, meta }) => [id, (meta as { reason?: string }).reason ?? null]));
  return rows.map((row) => toEntry(row, viewer, reasons.get(row.id)));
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
  // Serialize the quota check across uploads, including uploads handled by another Gateway.
  await tx.execute(sql`lock table ${contentAudio} in share row exclusive mode`);
  if (!(await blob.exists(blobKey))) {
    if (await blob.totalBytes('content/') + data.length > capBytes) {
      throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
    }
    await blob.put(blobKey, Readable.from([data]), { contentType: 'audio/wav', maxBytes: CONTENT_LIMITS.audioBytes });
  }
  return { sha256, blobKey };
}

/**
 * Nút "Tạo âm thanh" (Task 14 làm lại, 2026-12-13): Gateway gọi `tts.synthesize` (năng lực trừu tượng,
 * nguồn chọn bằng `TTS_PROVIDER`) rồi lưu như bản máy dựng của trạm cũ: `in_review`, nguồn `worker`,
 * `editedBy` trống. Tiếng một âm tiết và miền Trung luôn `needsHuman` (luật D9).
 */
export async function synthesizeAudio(
  db: Db, blob: BlobStore, tts: TtsProvider, input: ContentAudioSynthesize, capBytes: number, now: Date, staff: Staff
) {
  assertIntroDialect([input.text], input.dialect);
  const { wav } = await tts.synthesize({ text: input.text, dialect: input.dialect });
  const data = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
  const needsHuman = input.dialect === 'central' || syllables(input.text).length <= 1;
  return db.transaction(async (tx) => {
    const { sha256, blobKey } = await storeAudio(tx, blob, data, capBytes);
    const [row] = await tx.insert(contentAudio).values({
      text: input.text, dialect: input.dialect, blobKey, sha256, status: 'in_review', origin: 'worker',
      editedBy: null, needsHuman, createdAt: now,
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
  validateAudioWav(data);
  const id = randomUUID();
  const sha256 = createHash('sha256').update(data).digest('hex');
  const blobKey = `content/audio/${sha256}.wav`;
  // Serialize the quota check across uploads, including uploads handled by another Gateway.
  await tx.execute(sql`lock table ${contentAudio} in share row exclusive mode`);
  if (!(await blob.exists(blobKey))) {
    if (await blob.totalBytes('content/') + data.length > capBytes) {
      throw new BlobError(507, 'content_storage_full', 'Kho tệp nội dung đã đầy');
    }
    await blob.put(blobKey, Readable.from([data]), { contentType: 'audio/wav', maxBytes: CONTENT_LIMITS.audioBytes });
  }
  const [row] = await tx.insert(contentAudio).values({
    ...input, id, blobKey, sha256, status: 'in_review', editedBy: staff.actorUserId, createdAt: now,
  }).returning();
  await insertAdminAudit(tx, { ...staff, action: 'content.audio_upload', targetType: 'content_audio', targetId: id });
  return toEntry(row, staff.actorUserId);
}

export async function reviewAudio(db: Db, id: string, decision: 'approve' | 'reject', staff: Staff, reason?: string) {
  const row = await withAdminAudit(db, {
    ...staff, action: decision === 'approve' ? 'content.audio_approve' : 'content.audio_reject',
    targetType: 'content_audio', targetId: id, meta: reason ? { reason } : undefined
  }, async (tx) => {
    // Two approvals for the same text must supersede in order, including the first approval.
    await tx.execute(sql`lock table ${contentAudio} in share row exclusive mode`);
    const [current] = await tx.select().from(contentAudio).where(eq(contentAudio.id, id));
    if (!current) throw new WorkflowError(404, 'not_found');
    if (current.status !== 'in_review') throw new WorkflowError(409, 'bad_state');
    if (current.editedBy === staff.actorUserId) throw new WorkflowError(403, 'self_review');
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
  return toEntry(row, staff.actorUserId, reason);
}

/**
 * Âm thanh Nhập môn chỉ dùng giọng Bắc (quy tắc `packDialect`): văn bản CHỈ thuộc các unit
 * `group: 'intro'` mà đưa vào hàng chờ miền khác Bắc thì từ chối, để trạm không dựng sai miền.
 * Văn bản chưa thuộc unit nào (đang soạn nháp) hoặc thuộc cả unit thường thì vẫn cho qua.
 */
function assertIntroDialect(texts: string[], dialect: ContentAudioQueue['dialect']): void {
  if (dialect === 'north') return;
  const units = getCourse().units;
  const intro = new Set(units.filter((unit) => unit.group === 'intro')
    .flatMap((unit) => speakableTexts(unit.id, 'north')));
  if (!intro.size) return;
  const other = new Set(units.filter((unit) => unit.group !== 'intro')
    .flatMap((unit) => speakableTexts(unit.id, 'north')));
  for (const text of texts) {
    const key = text.normalize('NFC').trim();
    if (intro.has(key) && !other.has(key)) throw new WorkflowError(422, 'intro_dialect');
  }
}

export async function queueAudio(db: Db, payload: ContentAudioQueue, now: Date, staff: Staff) {
  assertIntroDialect(payload.texts, payload.dialect);
  const id = randomUUID();
  await withAdminAudit(db, { ...staff, action: 'content.audio_queue', targetType: 'content_job', targetId: id }, async (tx) => {
    await tx.insert(contentJobs).values({
      id, kind: 'tts', status: 'queued', payload, createdBy: staff.actorUserId, createdAt: now, updatedAt: now
    });
  });
  return { id };
}
