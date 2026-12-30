import type { ContentExportQuery } from '@vietlearning/contracts/api/content-import';
import { ContentBundleSchema, UnitPackSchema, UnitSchema, type AuthoringContentKind, type SharedPack } from '@vietlearning/contracts/course';
import type { Db } from '../../../db/client.js';
import { allApproved, getApproved, listCurrent, loadCurrentBundle } from '../repo.js';
import { bundleEntries, collectRefs, type Ref } from '../refs.js';
import { bundleFields } from './json.js';

const CourseExportSchema = ContentBundleSchema.omit({
  roleplayScenarios: true, cultureCards: true, honorificPairs: true, dialectEntries: true, appPages: true, toneSets: true, pitchReferences: true, deprecatedLearnerIds: true,
});

export async function exportContent(db: Db, { unit: id, state }: ContentExportQuery) {
  const bundle = CourseExportSchema.parse(await (state === 'approved' ? allApproved(db) : loadCurrentBundle(db)));
  if (id === 'all') return bundle;
  let unit = bundle.course.units.find((item) => item.id === id);
  if (!unit) {
    const row = state === 'approved' ? await getApproved(db, id) : (await listCurrent(db, 'unit')).find((item) => item.id === id);
    if (row?.kind === 'unit' && (state === 'current' || !row.deprecated)) unit = UnitSchema.parse(row.doc);
  }
  if (!unit) return undefined;

  const key = ({ kind, id }: { kind: AuthoringContentKind; id: string }) => `${kind}:${id}`;
  const entries = new Map(bundleEntries(bundle).map((entry) => [key(entry), entry]));
  const pending: Ref[] = [
    ...collectRefs('unit', unit),
    ...bundle.stories.filter((item) => item.unit === id).map((item) => ({ kind: 'story' as const, id: item.id })),
    ...bundle.dialogues.filter((item) => item.unit === id).map((item) => ({ kind: 'dialogue' as const, id: item.id })),
  ];
  const seen = new Set<string>();
  const items: Record<string, unknown[]> = {};
  for (const ref of pending) {
    if (ref.kind === 'unit' || ref.kind === 'course' || seen.has(key(ref))) continue;
    seen.add(key(ref));
    const entry = entries.get(key(ref));
    if (!entry) continue;
    (items[bundleFields[ref.kind]] ??= []).push(entry.doc);
    pending.push(...collectRefs(ref.kind, entry.doc));
  }
  return UnitPackSchema.parse({ unit, items: items as SharedPack });
}
