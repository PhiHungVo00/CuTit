import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import {
  AdminContentJobsQuerySchema,
  AdminContentJobsResponseSchema,
  CONTENT_JOB_ERROR_MAX,
  ContentJobFormatSchema
} from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { schema } from '../../db/client.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { parseOr400, respond } from '../../lib/validate.js';
import type { Guard } from './feedback.js';

const jobs = schema.contentJobs;

const shortError = (err: string | null): string | null => {
  if (!err) return null;
  const clean = err.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  return clean.length > CONTENT_JOB_ERROR_MAX ? `${clean.slice(0, CONTENT_JOB_ERROR_MAX - 1)}…` : clean;
};

/**
 * `GET /admin/v1/jobs` — danh sách việc nền `content_jobs` (chỉ đọc, chỉ chủ app).
 * Không trả `payload`, `result`, tên tệp gốc, `lockedBy` hay UUID đầy đủ của người tạo.
 */
export const adminJobsRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, guard }) => {
  server.get('/jobs', { preHandler: guard('owner') }, async (req, reply) => {
    const q = parseOr400(AdminContentJobsQuerySchema, req.query, reply);
    if (!q) return reply;
    const cursor = q.cursor ? decodeCursor(q.cursor) : null;
    if (q.cursor && !cursor) return reply.status(400).send({ error: 'invalid_request', message: 'cursor không hợp lệ' });

    const d = await db.get();
    const rows = await d
      .select({
        id: jobs.id,
        kind: jobs.kind,
        status: jobs.status,
        format: sql<string | null>`${jobs.payload}->>'format'`,
        error: jobs.error,
        createdBy: jobs.createdBy,
        createdAt: jobs.createdAt,
        updatedAt: jobs.updatedAt,
        createdAtText: sql<string>`${jobs.createdAt}::text`
      })
      .from(jobs)
      .where(
        and(
          q.kind ? eq(jobs.kind, q.kind) : undefined,
          q.status ? eq(jobs.status, q.status) : undefined,
          cursor ? sql`(${jobs.createdAt}, ${jobs.id}) < (${cursor.t}::timestamptz, ${cursor.i}::uuid)` : undefined
        )
      )
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(q.limit + 1);

    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return respond(AdminContentJobsResponseSchema, {
      items: page.map((r) => {
        const format = r.kind === 'import' ? ContentJobFormatSchema.safeParse(r.format) : null;
        return {
          id: r.id,
          kind: r.kind,
          status: r.status,
          format: format?.success ? format.data : null,
          error: shortError(r.error),
          createdByShort: r.createdBy ? r.createdBy.slice(0, 8) : null,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString()
        };
      }),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.createdAtText, last.id) : null
    });
  });
};
