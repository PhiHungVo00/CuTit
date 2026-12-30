import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { ContentImportFormatSchema } from '@vietlearning/contracts/api/content-import';
import type { FastifyBaseLogger } from 'fastify';
import { schema, type Db, type DbProvider } from '../db/client.js';
import type { LlmProvider } from '../providers/llm.js';
import type { Tx } from '../services/admin/audit.js';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { ImportReadError, importBlobKey } from '../services/content/import/types.js';
import { runImport } from '../services/content/import/pipeline.js';
import { CONTENT_LIMITS, lockContentStorage } from '../services/content/limits.js';

const jobs = schema.contentJobs;
const LEASE_MS = 5 * 60_000;
// Một lượt AI dài nhất + 1 phút cho xử lý kết quả, lưu bản xem trước và độ trễ.
const AI_LEASE_MS = CONTENT_LIMITS.aiChunkMaxMs + 60_000;
const ZIP_PREVIEW_MS = 24 * 60 * 60_000;

const importPending = and(eq(jobs.kind, 'import'), inArray(jobs.status, ['queued', 'running']));

/** Kiểm nhanh trước khi tải; luôn kiểm lại khi giữ khóa kho để nhận việc trong cùng giao dịch. */
export async function importQueueFull(tx: Db | Tx, userId: string): Promise<boolean> {
  const [pending] = await tx.select({
    total: count(),
    own: sql<number>`count(*) filter (where ${jobs.createdBy} = ${userId})`.mapWith(Number),
  }).from(jobs).where(importPending);
  return pending.total >= CONTENT_LIMITS.importPendingTotal || pending.own >= CONTENT_LIMITS.importPendingPerEditor;
}

async function removeUnusedSources(db: Db, blob: BlobStore): Promise<void> {
  const list = blob.listKeys?.bind(blob);
  if (!list) return;
  await db.transaction(async (tx) => {
    await lockContentStorage(tx);
    const retained = await tx.select({ id: jobs.id, payload: jobs.payload }).from(jobs).where(or(
      importPending,
      and(eq(jobs.kind, 'import'), eq(jobs.status, 'ready'),
        sql`${jobs.payload}->>'format' = 'zip' and ${jobs.result} ? 'assets'`),
    ));
    const keep = new Set(retained.map(({ id, payload }) =>
      importBlobKey(id, ContentImportFormatSchema.catch('json').parse((payload as { format?: unknown })?.format))));
    for await (const key of list('content/import/')) {
      if (SOURCE_FILE.test(key) && !keep.has(key)) await blob.delete(key);
    }
  }, { isolationLevel: 'read committed' });
}

const SOURCE_FILE = /^content\/import\/[a-f0-9-]{36}\.(json|csv|xlsx|zip|docx|pdf|txt)$/;

export async function expireZipPreviews(
  db: Db, blob: BlobStore, now: Date, log?: FastifyBaseLogger, jobId?: string, createdBy?: string
): Promise<void> {
  const expired = await db.update(jobs).set({
    status: 'failed', error: 'import_expired', result: null, updatedAt: now,
  }).where(and(eq(jobs.kind, 'import'), eq(jobs.status, 'ready'), lt(jobs.updatedAt, new Date(now.getTime() - ZIP_PREVIEW_MS)),
    sql`${jobs.payload}->>'format' = 'zip' and ${jobs.result} ? 'assets'`,
    jobId === undefined ? undefined : eq(jobs.id, jobId),
    createdBy === undefined ? undefined : eq(jobs.createdBy, createdBy))).returning({ id: jobs.id });
  for (const { id } of expired) {
    await blob.delete(importBlobKey(id, 'zip')).catch(() => log?.warn({ jobId: id }, 'content import source cleanup failed'));
  }
}

/** `llm` chỉ dùng cho tài liệu Word/PDF/văn bản (Task 15); vắng => các tài liệu đó thất bại `ai_unavailable`. */
export async function runNextImport(
  db: Db, blob: BlobStore, clock: () => Date, log?: FastifyBaseLogger, llm?: LlmProvider | null,
  aiImportEnabled?: () => Promise<boolean>
): Promise<void> {
  const now = clock();
  const available = and(eq(jobs.kind, 'import'), or(
    eq(jobs.status, 'queued'),
    and(eq(jobs.status, 'running'), lt(jobs.lockedUntil, now))
  ));
  const [candidate] = await db.select({ id: jobs.id }).from(jobs).where(available).orderBy(asc(jobs.createdAt), asc(jobs.id)).limit(1);
  if (!candidate) return;
  const lockedBy = randomUUID();
  const [job] = await db.update(jobs).set({
    status: 'running', lockedBy, lockedUntil: new Date(now.getTime() + LEASE_MS), updatedAt: now,
  }).where(and(eq(jobs.id, candidate.id), available)).returning({ id: jobs.id, payload: jobs.payload });
  if (!job) return;

  const payload = job.payload as { format?: unknown; name?: string };
  const format = ContentImportFormatSchema.catch('json').parse(payload?.format);
  const owned = and(eq(jobs.id, job.id), eq(jobs.status, 'running'), eq(jobs.lockedBy, lockedBy));
  // Gia hạn theo tiến độ thay vì giữ khóa suốt tài liệu: worker chết vẫn thu hồi được.
  // Nếu chủ mới đã nhận việc, không gửi thêm đoạn nào cho AI và không ghi đè kết quả.
  async function renewForChunk() {
    const renewedAt = clock();
    const [held] = await db.update(jobs).set({
      lockedUntil: new Date(renewedAt.getTime() + AI_LEASE_MS), updatedAt: renewedAt,
    }).where(owned).returning({ id: jobs.id });
    if (!held) throw new ImportReadError('read_failed');
  }
  const isAi = format === 'docx' || format === 'pdf' || format === 'txt';
  const activeLlm = isAi && aiImportEnabled && !(await aiImportEnabled()) ? undefined : (llm ?? undefined);
  const outcome = await runImport(db, blob, { id: job.id, format, name: payload?.name }, activeLlm, renewForChunk)
    .then((result) => ({ status: 'ready' as const, result, error: null }))
    .catch((err: unknown) => {
      if (!(err instanceof ImportReadError)) log?.warn({ jobId: job.id, name: err instanceof Error ? err.name : undefined }, 'content import read failed');
      return { status: 'failed' as const, result: err instanceof ImportReadError && err.detail ? { detail: err.detail.slice(0, 250) } : null,
        error: err instanceof ImportReadError ? err.code : 'read_failed' };
    });
  const [finished] = await db.update(jobs).set({
    ...outcome, lockedBy: null, lockedUntil: null, updatedAt: clock(),
  }).where(owned).returning({ id: jobs.id });
  if (finished && !(outcome.status === 'ready' && outcome.result.assets)) {
    await blob.delete(importBlobKey(job.id, format)).catch(() => log?.warn({ jobId: job.id }, 'content import source cleanup failed'));
  }
}

export function createContentJobs({ db, blob, clock, log, llm, aiImportEnabled }: {
  db: DbProvider;
  blob: BlobStore;
  clock: () => Date;
  log: FastifyBaseLogger;
  llm?: LlmProvider | null;
  aiImportEnabled?: () => Promise<boolean>;
}) {
  let mayHaveJobs = true;
  let generation = 0;
  const purges = new Set<Promise<void>>();

  function wake(): void {
    mayHaveJobs = true;
    generation += 1;
  }

  async function runIfNeeded(): Promise<boolean> {
    if (!mayHaveJobs) return false;
    const gen = generation;
    try {
      const d = await db.get();
      await runNextImport(d, blob, clock, log, llm, aiImportEnabled);
      const pending = await d.select({ id: jobs.id }).from(jobs).where(importPending).limit(1);
      // Giữ cờ nếu có lượt đánh thức xen vào lúc đang quét.
      if (pending.length === 0 && generation === gen) mayHaveJobs = false;
      return true;
    } catch (err) {
      wake();
      throw err;
    }
  }

  async function purgeZips(): Promise<void> {
    const purge = (async () => {
      const d = await db.get();
      await expireZipPreviews(d, blob, clock(), log);
      await removeUnusedSources(d, blob);
    })()
      .catch((err: unknown) => log.warn({ name: err instanceof Error ? err.name : undefined }, 'content import ZIP purge failed'));
    purges.add(purge);
    try {
      await purge;
    } finally {
      purges.delete(purge);
      wake();
    }
  }

  function start(): () => Promise<void> {
    let active: Promise<boolean | void> | undefined;
    const timer = setInterval(() => {
      if (active) return;
      active = runIfNeeded()
        .catch((err: unknown) => log.warn({ name: err instanceof Error ? err.name : undefined }, 'content import worker failed'))
        .finally(() => { active = undefined; });
    }, 2_000).unref();
    return async () => {
      clearInterval(timer);
      await active;
      await Promise.all(purges);
    };
  }

  return { runIfNeeded, wake, start, purgeZips };
}
