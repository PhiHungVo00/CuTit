import { desc, eq, sql } from 'drizzle-orm';
import { withPublished } from '@vietlearning/content';
import { PLACEMENT_QUESTIONS, type PlacementQuestion } from '@vietlearning/content/placement-server';
import { schema, type Db } from '../../db/client.js';

const { contentReleases } = schema;

export function placementBank(questions?: PlacementQuestion[], deprecatedIds?: string[]): readonly PlacementQuestion[] {
  return withPublished(PLACEMENT_QUESTIONS, questions, deprecatedIds);
}

/** Versions remain available after publish and rollback. Version zero pins the original bank. */
export async function readPlacementBank(db: Db, version?: number) {
  if (version === 0) return { bank: PLACEMENT_QUESTIONS, version };
  const [row] = await db.select({
    version: contentReleases.version,
    questions: sql<PlacementQuestion[] | null>`${contentReleases.snapshot} -> 'placementQuestions'`,
    deprecatedIds: sql<string[] | null>`${contentReleases.snapshot} -> 'deprecatedPlacementIds'`,
  }).from(contentReleases)
    .where(version === undefined ? undefined : eq(contentReleases.version, version))
    .orderBy(desc(contentReleases.version)).limit(1);
  return {
    bank: placementBank(row?.questions ?? undefined, row?.deprecatedIds ?? undefined),
    version: row?.version ?? 0,
  };
}
