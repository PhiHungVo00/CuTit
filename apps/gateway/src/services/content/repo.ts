import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { ID_PREFIX, type AuthoringBundle, type AuthoringContentKind as ContentKind, type CourseOrder } from '@vietlearning/contracts/course';
import { schema, type Db } from '../../db/client.js';
import type { Tx } from '../admin/audit.js';
import { BUNDLE_FIELDS } from './refs.js';

const { contentEntries, contentIdSeq } = schema;
export type EntryRow = typeof contentEntries.$inferSelect;

export async function lockReleases(tx: Tx): Promise<void> {
  await tx.execute(sql`lock table ${schema.contentReleases} in share row exclusive mode`);
}

export async function lockContentWrite(tx: Tx): Promise<void> {
  await tx.execute(sql`lock table ${contentEntries} in row exclusive mode`);
}

const EDITING = ['draft', 'in_review'] as const;
const PRIORITY: Record<EntryRow['status'], number> = { draft: 4, in_review: 4, approved: 3, rejected: 2, superseded: 1 };

/** Mỗi `id` một dòng: bản đang sửa nếu có, rồi bản đã duyệt, rồi bản bị từ chối; bản cũ hơn (superseded) chỉ khi không còn gì khác. */
export async function listCurrent(db: Db, kind?: ContentKind): Promise<EntryRow[]> {
  const rows = await db.select().from(contentEntries).where(kind ? eq(contentEntries.kind, kind) : undefined);
  const best = new Map<string, EntryRow>();
  for (const r of rows) {
    const cur = best.get(r.id);
    if (!cur || PRIORITY[r.status] > PRIORITY[cur.status] || (PRIORITY[r.status] === PRIORITY[cur.status] && r.rev > cur.rev)) best.set(r.id, r);
  }
  return [...best.values()].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

export async function getApproved(db: Db, id: string): Promise<EntryRow | undefined> {
  const [r] = await db.select().from(contentEntries).where(and(eq(contentEntries.id, id), eq(contentEntries.status, 'approved')));
  return r;
}

export async function getEditing(db: Db, id: string): Promise<EntryRow | undefined> {
  const [r] = await db.select().from(contentEntries).where(and(eq(contentEntries.id, id), inArray(contentEntries.status, [...EDITING])));
  return r;
}

export interface ApprovedState {
  bundle: AuthoringBundle;
  /** unit đã duyệt nhưng không nằm trong `course.unitIds` (bị bỏ khỏi bundle; phát hành báo lỗi) */
  orphanUnits: string[];
  /** unit nằm trong `course.unitIds` nhưng không có bản đã duyệt */
  missingUnits: string[];
}

const DEPRECATED_LEARNER_FIELDS = {
  roleplay_scenario: 'roleplayScenarios',
  culture_card: 'cultureCards',
  honorific_pair: 'honorificPairs',
  dialect_entry: 'dialectEntries',
  tone_set: 'toneSets',
} as const;

const MAX_SEQ_ID = 2_147_483_647;

/** Số lớn nhất của mã `<tiền tố><số>` trong danh sách mã bất kỳ loại nào (mã không khớp, ví dụ `d-u1`, bị bỏ qua). */
export function maxNumericId(kind: Exclude<ContentKind, 'course'>, ids: Iterable<string>): number {
  const prefix = ID_PREFIX[kind];
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
  let max = 0;
  for (const id of ids) {
    const m = re.exec(id);
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isSafeInteger(n) && n < MAX_SEQ_ID && n > max) max = n;
  }
  return max;
}

/**
 * Bundle từ các bản ĐÃ DUYỆT (bỏ mục `deprecated`, nhưng giữ danh sách mã người học bị ngừng dùng để `withPublished`
 * gỡ cả bản đóng gói). Thứ tự unit theo `unitIds` của mục `course` đã duyệt. Mỗi mảng sắp theo mã (số học).
 */
export async function loadApproved(db: Pick<Db, 'select'>): Promise<ApprovedState> {
  const rows = await db
    .select()
    .from(contentEntries)
    .where(eq(contentEntries.status, 'approved'));
  const active = rows.filter((r) => !r.deprecated);
  const state = assembleBundle(active);
  const deprecated: Record<string, string[]> = {};
  for (const r of rows) {
    if (!r.deprecated) continue;
    if (r.kind === 'placement_question') (state.bundle.deprecatedPlacementIds ??= []).push(r.id);
    const field = DEPRECATED_LEARNER_FIELDS[r.kind as keyof typeof DEPRECATED_LEARNER_FIELDS];
    if (field) (deprecated[field] ??= []).push(r.id);
  }
  state.bundle.deprecatedPlacementIds?.sort();
  for (const ids of Object.values(deprecated)) ids.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (Object.keys(deprecated).length) {
    state.bundle.deprecatedLearnerIds = deprecated as AuthoringBundle['deprecatedLearnerIds'];
  }
  return state;
}

export async function loadCurrentBundle(db: Db): Promise<AuthoringBundle> {
  return assembleBundle(await listCurrent(db)).bundle;
}

function assembleBundle(rows: EntryRow[]): ApprovedState {
  rows.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const bundle: AuthoringBundle = {
    course: { id: 'vi-a1', units: [] },
    words: [], sentences: [], letters: [], rimes: [], syllables: [], media: [], situations: [], stories: [], dialogues: []
  };
  const units = new Map<string, AuthoringBundle['course']['units'][number]>();
  let order: CourseOrder | undefined;
  for (const r of rows) {
    if (r.kind === 'course') order = r.doc as CourseOrder;
    else if (r.kind === 'unit') units.set(r.id, r.doc as never);
    else (bundle[BUNDLE_FIELDS[r.kind as keyof typeof BUNDLE_FIELDS]] ??= []).push(r.doc as never);
  }
  const unitIds = order?.unitIds ?? [];
  const missingUnits: string[] = [];
  for (const id of unitIds) {
    const u = units.get(id);
    if (u) bundle.course.units.push(u);
    else missingUnits.push(id);
  }
  const listed = new Set(unitIds);
  const orphanUnits = [...units.keys()].filter((id) => !listed.has(id));
  return { bundle, orphanUnits, missingUnits };
}

export async function allApproved(db: Db): Promise<AuthoringBundle> {
  return (await loadApproved(db)).bundle;
}

/** Cấp mã mới: vượt qua mọi mã `<tiền tố><số>` đã bị chiếm bởi bất kỳ loại nào, tăng `content_id_seq` nguyên tử. */
export async function allocateId(db: Db, kind: Exclude<ContentKind, 'course'>): Promise<string> {
  const prefix = ID_PREFIX[kind];
  const rows = await db
    .selectDistinct({ id: contentEntries.id })
    .from(contentEntries)
    .where(like(contentEntries.id, `${prefix}%`));
  const floor = maxNumericId(kind, rows.map((row) => row.id)) + 1;
  const [r] = await db
    .insert(contentIdSeq)
    .values({ kind, next: floor + 1 })
    .onConflictDoUpdate({
      target: contentIdSeq.kind,
      set: { next: sql`greatest(${contentIdSeq.next}, ${floor}::int) + 1` },
    })
    .returning({ next: contentIdSeq.next });
  return `${prefix}${r.next - 1}`;
}
