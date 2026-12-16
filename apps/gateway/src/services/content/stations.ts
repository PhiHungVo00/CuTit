import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { and, asc, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type {
  StationCreated, StationEntry, StationResultFields, StationResultResponse,
} from '@vietlearning/contracts/api/content-station';
import { schema, type Db } from '../../db/client.js';
import { insertAdminAudit, withAdminAudit, type AdminAuditEntry } from '../admin/audit.js';
import { BlobError, type BlobStore } from '../blob/BlobStore.js';
import { syllables } from '../assessment/text.js';
import { validateAudioWav } from './audio.js';
import { CONTENT_LIMITS } from './limits.js';
import { WorkflowError } from './workflow.js';

const { ttsStations, contentJobs, contentAudio } = schema;
type StationRow = typeof ttsStations.$inferSelect;
type Staff = Pick<AdminAuditEntry, 'actorKind' | 'ipHash' | 'userAgent'> & { actorUserId: string };
type Dialect = 'north' | 'central' | 'south';

/** Lỗi của API trạm (mã trạm không phải tài khoản người dùng, không qua adminHook). */
export class StationError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string
  ) {
    super(code);
    this.name = 'StationError';
  }
}

export const STATION_TOKEN_PREFIX = 'bct_st_';
/** Khóa một việc cho trạm tối đa 10 phút; hết khóa mà chưa nộp kết quả thì trạm khác nhặt lại được. */
export const STATION_CLAIM_LEASE_MS = 10 * 60_000;
/** Chặn một trạm bị lộ mã gửi việc dồn dập: 120 lượt/phút theo từng trạm. */
export const STATION_RATE_LIMIT_PER_MINUTE = 120;

const TOKEN_RE = /^bct_st_[A-Za-z0-9_-]{43}$/;
const DIALECTS: readonly Dialect[] = ['north', 'central', 'south'];

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toEntry(row: StationRow): StationEntry {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

/** Cấp mã trạm mới: mã gốc chỉ trả một lần ở đây, DB chỉ giữ băm của nó. */
export async function createStation(db: Db, name: string, staff: Staff, now: Date): Promise<StationCreated> {
  const token = STATION_TOKEN_PREFIX + randomBytes(32).toString('base64url');
  const id = randomUUID();
  const row = await withAdminAudit(db, {
    ...staff, action: 'content.station_create', targetType: 'tts_station', targetId: id, meta: { name },
  }, async (tx) => {
    const [created] = await tx.insert(ttsStations).values({
      id, name, tokenHash: hashToken(token), createdBy: staff.actorUserId, createdAt: now,
    }).returning();
    return created;
  });
  return { ...toEntry(row), token };
}

export async function listStations(db: Db): Promise<StationEntry[]> {
  const rows = await db.select().from(ttsStations).orderBy(desc(ttsStations.createdAt), desc(ttsStations.id));
  return rows.map(toEntry);
}

/** Thu hồi mã trạm: từ đó mã cũ bị từ chối ngay. Thu hồi lại trạm đã thu hồi thì trả nguyên trạng, không ghi nhật ký trùng. */
export async function revokeStation(db: Db, id: string, staff: Staff, now: Date): Promise<StationEntry> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(ttsStations).where(eq(ttsStations.id, id));
    if (!current) throw new WorkflowError(404, 'not_found');
    if (current.revokedAt) return toEntry(current);
    const [updated] = await tx.update(ttsStations).set({ revokedAt: now })
      .where(and(eq(ttsStations.id, id), isNull(ttsStations.revokedAt))).returning();
    if (!updated) return toEntry(current);
    await insertAdminAudit(tx, {
      ...staff, action: 'content.station_revoke', targetType: 'tts_station', targetId: id,
    });
    return toEntry(updated);
  });
}

export interface StationPrincipal {
  id: string;
  name: string;
}

/** Xác thực bằng mã trạm (Bearer). Sai định dạng, sai mã hay đã thu hồi đều trả null -> route trả 401. */
export async function authenticateStation(db: Db, token: string | null | undefined): Promise<StationPrincipal | null> {
  if (!token || !TOKEN_RE.test(token)) return null;
  const [row] = await db.select().from(ttsStations).where(eq(ttsStations.tokenHash, hashToken(token)));
  if (!row || row.revokedAt) return null;
  return { id: row.id, name: row.name };
}

/** Bộ đếm theo cửa sổ phút cho từng trạm (Gateway chạy một tiến trình như các giới hạn khác). */
const rateBuckets = new Map<string, { bucket: number; count: number }>();

export function assertStationRate(stationId: string, now: Date): void {
  const bucket = Math.floor(now.getTime() / 60_000);
  for (const [key, value] of rateBuckets) {
    if (value.bucket < bucket - 1) rateBuckets.delete(key);
  }
  const current = rateBuckets.get(stationId);
  if (!current || current.bucket !== bucket) {
    rateBuckets.set(stationId, { bucket, count: 1 });
    return;
  }
  current.count += 1;
  if (current.count > STATION_RATE_LIMIT_PER_MINUTE) throw new StationError(429, 'rate_limited');
}

interface TtsPayload {
  texts: string[];
  dialect: Dialect;
  currentText?: string;
}

function parsePayload(raw: unknown): TtsPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as { texts?: unknown; dialect?: unknown; currentText?: unknown };
  if (!DIALECTS.includes(value.dialect as Dialect)) return null;
  const texts = Array.isArray(value.texts)
    ? value.texts.filter((text): text is string => typeof text === 'string')
      .map((text) => text.normalize('NFC').trim()).filter(Boolean)
    : [];
  const currentText = typeof value.currentText === 'string' && value.currentText.trim()
    ? value.currentText.normalize('NFC').trim() : undefined;
  return { texts, dialect: value.dialect as Dialect, currentText };
}

function completedOf(result: unknown): Array<Record<string, unknown>> {
  if (!result || typeof result !== 'object') return [];
  const completed = (result as { completed?: unknown }).completed;
  return Array.isArray(completed)
    ? completed.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    : [];
}

function availableJobs(now: Date) {
  return and(
    eq(contentJobs.kind, 'tts'),
    or(eq(contentJobs.status, 'queued'), and(eq(contentJobs.status, 'running'), lt(contentJobs.lockedUntil, now))),
  );
}

/**
 * Nhận một văn bản từ hàng chờ `content_jobs` (Task 12 tạo việc theo cụm `texts`).
 * Lấy văn bản đầu cụm vào `currentText`, phần còn lại giữ trong payload; nộp kết quả xong
 * cụm lại về `queued` (còn văn bản) hoặc `ready` (hết). Khóa 10 phút: hết khóa thì nhặt lại
 * đúng văn bản đang làm dở, không làm trùng với trạm đang giữ việc còn hạn.
 */
export async function claimStationJob(
  db: Db, station: StationPrincipal, now: Date,
): Promise<{ job: { id: string; text: string; dialect: Dialect } | null }> {
  assertStationRate(station.id, now);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const available = availableJobs(now);
    const [candidate] = await db.select({ id: contentJobs.id, payload: contentJobs.payload })
      .from(contentJobs).where(available)
      .orderBy(asc(contentJobs.createdAt), asc(contentJobs.id)).limit(1);
    if (!candidate) return { job: null };
    const payload = parsePayload(candidate.payload);
    if (!payload || (!payload.currentText && !payload.texts.length)) {
      // Payload hỏng không có văn bản nào để dựng: đánh dấu failed rồi thử việc kế.
      await db.update(contentJobs).set({
        status: 'failed', error: 'invalid_payload', lockedBy: null, lockedUntil: null, updatedAt: now,
      }).where(and(eq(contentJobs.id, candidate.id), available));
      continue;
    }
    const text = payload.currentText ?? payload.texts[0]!;
    const rest = payload.currentText ? payload.texts : payload.texts.slice(1);
    const [claimed] = await db.update(contentJobs).set({
      status: 'running',
      lockedBy: station.id,
      lockedUntil: new Date(now.getTime() + STATION_CLAIM_LEASE_MS),
      payload: { texts: rest, dialect: payload.dialect, currentText: text },
      updatedAt: now,
    }).where(and(eq(contentJobs.id, candidate.id), available)).returning({ id: contentJobs.id });
    if (!claimed) continue; // trạm khác vừa nhận việc này: chọn lại từ đầu
    await db.update(ttsStations).set({ lastUsedAt: now }).where(eq(ttsStations.id, station.id));
    return { job: { id: candidate.id, text, dialect: payload.dialect } };
  }
  return { job: null };
}

/**
 * Nhận tệp WAV trạm gửi về: kiểm WAV như bản tải lên (Task 12), ghi `content_audio`
 * `in_review` nguồn `worker`. Tiếng một âm tiết và miền `central` luôn `needsHuman`
 * ở máy chủ, dù trạm gửi `false` (luật D9: STT tự chấm không đáng tin với hai nhóm này).
 */
export async function submitStationResult(
  db: Db, blob: BlobStore, station: StationPrincipal, jobId: string, data: Buffer,
  fields: StationResultFields, capBytes: number, now: Date,
): Promise<StationResultResponse> {
  validateAudioWav(data);
  assertStationRate(station.id, now);
  return db.transaction(async (tx) => {
    const [job] = await tx.select().from(contentJobs).where(eq(contentJobs.id, jobId)).for('update');
    if (!job || job.kind !== 'tts') throw new StationError(404, 'not_found');
    if (job.status !== 'running') throw new StationError(409, 'bad_state');
    if (job.lockedBy !== station.id) throw new StationError(403, 'forbidden');
    const payload = parsePayload(job.payload);
    const text = payload?.currentText ?? payload?.texts[0];
    if (!payload || !text) throw new StationError(409, 'bad_state');
    const rest = payload.currentText ? payload.texts : payload.texts.slice(1);
    const needsHuman = fields.needsHuman || payload.dialect === 'central' || syllables(text).length <= 1;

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
    const [audio] = await tx.insert(contentAudio).values({
      text, dialect: payload.dialect, blobKey, sha256, status: 'in_review', origin: 'worker',
      editedBy: null, needsHuman, createdAt: now,
    }).returning();

    const jobStatus = rest.length ? 'queued' as const : 'ready' as const;
    await tx.update(contentJobs).set({
      status: jobStatus,
      payload: { texts: rest, dialect: payload.dialect },
      result: {
        completed: [...completedOf(job.result), {
          text, audioId: audio!.id, wer: fields.wer, needsHuman,
        }],
      },
      error: null,
      lockedBy: null,
      lockedUntil: null,
      updatedAt: now,
    }).where(eq(contentJobs.id, jobId));
    await tx.update(ttsStations).set({ lastUsedAt: now }).where(eq(ttsStations.id, station.id));
    return { jobId, audioId: audio!.id, text, dialect: payload.dialect, needsHuman, jobStatus };
  });
}
