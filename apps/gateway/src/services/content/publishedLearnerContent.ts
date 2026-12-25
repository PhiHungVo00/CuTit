import { desc, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { ZodType } from 'zod';
import { schema, type DbProvider } from '../../db/client.js';

const { contentReleases } = schema;

/** Chỉ đọc phần cần dùng của bản phát hành mới nhất, kể cả khi bản đó được phát hành ở tiến trình khác. */
export async function readPublishedLearnerContent<T>(
  db: DbProvider,
  field: 'roleplayScenarios' | 'cultureCards',
  contract: ZodType<T>,
  log: FastifyBaseLogger,
): Promise<T | undefined> {
  try {
    const [row] = await (await db.get())
      .select({ items: sql<unknown>`${contentReleases.snapshot} -> ${field}::text` })
      .from(contentReleases).orderBy(desc(contentReleases.version)).limit(1);
    if (row?.items == null) return undefined;
    const parsed = contract.safeParse(row.items);
    if (parsed.success) return parsed.data;
    log.warn({ field }, 'Invalid published learner content');
  } catch (err) {
    log.warn({ err, field }, 'Could not read published learner content');
  }
  return undefined;
}
