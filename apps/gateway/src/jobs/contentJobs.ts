import { randomUUID } from 'node:crypto';
import { and, asc, eq, lt, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { schema, type Db, type DbProvider } from '../db/client.js';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { ImportReadError, importBlobKey } from '../services/content/import/types.js';
import { runImport } from '../services/content/import/pipeline.js';

const jobs = schema.contentJobs;
const LEASE_MS = 5 * 60_000;

export async function runNextImport(db: Db, blob: BlobStore, clock: () => Date, log?: FastifyBaseLogger): Promise<void> {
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
  }).where(and(eq(jobs.id, candidate.id), available)).returning({ id: jobs.id });
  if (!job) return;

  const outcome = await runImport(db, blob, job)
    .then((result) => ({ status: 'ready' as const, result, error: null }))
    .catch((err: unknown) => {
      if (!(err instanceof ImportReadError)) log?.warn({ jobId: job.id, name: err instanceof Error ? err.name : undefined }, 'content import read failed');
      return { status: 'failed' as const, result: null, error: err instanceof ImportReadError ? err.code : 'read_failed' };
    });
  const [finished] = await db.update(jobs).set({
    ...outcome, lockedBy: null, lockedUntil: null, updatedAt: clock(),
  }).where(and(eq(jobs.id, job.id), eq(jobs.lockedBy, lockedBy))).returning({ id: jobs.id });
  if (finished) {
    await blob.delete(importBlobKey(job.id)).catch(() => log?.warn({ jobId: job.id }, 'content import source cleanup failed'));
  }
}

export function startContentJobs(db: DbProvider, blob: BlobStore, clock: () => Date, log: FastifyBaseLogger) {
  let active: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (active) return;
    active = db.get().then((d) => runNextImport(d, blob, clock, log))
      .catch((err: unknown) => log.warn({ name: err instanceof Error ? err.name : undefined }, 'content import worker failed'))
      .finally(() => { active = undefined; });
  }, 2_000).unref();
  return async () => {
    clearInterval(timer);
    await active;
  };
}
