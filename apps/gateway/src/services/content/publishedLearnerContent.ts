import { desc, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { z, type ZodType } from 'zod';
import { schema, type DbProvider } from '../../db/client.js';

const { contentReleases } = schema;
const DeprecatedIdListSchema = z.array(z.string().min(1).max(64));

export interface PublishedLearnerSection<T> {
  items?: T;
  deprecatedIds?: string[];
}

/** Chỉ đọc phần cần dùng của bản phát hành mới nhất (kèm mã ngừng dùng), kể cả khi phát hành ở tiến trình khác. */
export async function readPublishedLearnerSection<T>(
  db: DbProvider,
  field: 'roleplayScenarios' | 'cultureCards',
  contract: ZodType<T>,
  log: FastifyBaseLogger,
): Promise<PublishedLearnerSection<T>> {
  try {
    const [row] = await (await db.get())
      .select({
        items: sql<unknown>`${contentReleases.snapshot} -> ${field}::text`,
        deprecatedIds: sql<unknown>`${contentReleases.snapshot} -> 'deprecatedLearnerIds' -> ${field}::text`,
      })
      .from(contentReleases).orderBy(desc(contentReleases.version)).limit(1);
    const out: PublishedLearnerSection<T> = {};
    if (row?.items != null) {
      const parsed = contract.safeParse(row.items);
      if (parsed.success) out.items = parsed.data;
      else log.warn({ field }, 'Invalid published learner content');
    }
    if (row?.deprecatedIds != null) {
      const parsedDep = DeprecatedIdListSchema.safeParse(row.deprecatedIds);
      if (parsedDep.success) out.deprecatedIds = parsedDep.data;
      else log.warn({ field }, 'Invalid published deprecated learner IDs');
    }
    return out;
  } catch (err) {
    log.warn({ err, field }, 'Could not read published learner content');
    return {};
  }
}

/** Chỉ đọc mảng mục đã phát hành của loại người học (giữ tương thích nơi gọi cũ). */
export async function readPublishedLearnerContent<T>(
  db: DbProvider,
  field: 'roleplayScenarios' | 'cultureCards',
  contract: ZodType<T>,
  log: FastifyBaseLogger,
): Promise<T | undefined> {
  return (await readPublishedLearnerSection(db, field, contract, log)).items;
}
