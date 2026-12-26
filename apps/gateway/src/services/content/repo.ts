import { and, eq, inArray, sql } from 'drizzle-orm';
import type { ContentBundle } from '@vietlearning/content';
import { ID_PREFIX, type ContentKind, type CourseOrder } from '@vietlearning/contracts/course';
import { schema, type Db } from '../../db/client.js';

const { contentEntries, contentIdSeq } = schema;
export type EntryRow = typeof contentEntries.$inferSelect;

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
  bundle: ContentBundle;
  /** unit đã duyệt nhưng không nằm trong `course.unitIds` (bị bỏ khỏi bundle; phát hành báo lỗi) */
  orphanUnits: string[];
  /** unit nằm trong `course.unitIds` nhưng không có bản đã duyệt */
  missingUnits: string[];
}

const FIELD: Record<Exclude<ContentKind, 'course' | 'unit'>, keyof Omit<ContentBundle, 'course'>> = {
  word: 'words',
  sentence: 'sentences',
  letter: 'letters',
  rime: 'rimes',
  syllable: 'syllables',
  media: 'media',
  situation: 'situations',
  story: 'stories',
  dialogue: 'dialogues'
};

/**
 * Bundle từ các bản ĐÃ DUYỆT (bỏ mục `deprecated`). Thứ tự unit theo `unitIds` của mục `course` đã duyệt.
 * Mỗi mảng sắp theo mã (số học) để kết quả ổn định giữa các lần chạy.
 */
export async function loadApproved(db: Pick<Db, 'select'>): Promise<ApprovedState> {
  const rows = await db
    .select()
    .from(contentEntries)
    .where(and(eq(contentEntries.status, 'approved'), eq(contentEntries.deprecated, false)));
  return assembleBundle(rows);
}

export async function loadCurrentBundle(db: Db): Promise<ContentBundle> {
  return assembleBundle(await listCurrent(db)).bundle;
}

function assembleBundle(rows: EntryRow[]): ApprovedState {
  rows.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const bundle: ContentBundle = {
    course: { id: 'vi-a1', units: [] },
    words: [], sentences: [], letters: [], rimes: [], syllables: [], media: [], situations: [], stories: [], dialogues: []
  };
  const units = new Map<string, ContentBundle['course']['units'][number]>();
  let order: CourseOrder | undefined;
  for (const r of rows) {
    if (r.kind === 'course') order = r.doc as CourseOrder;
    else if (r.kind === 'unit') units.set(r.id, r.doc as never);
    else (bundle[FIELD[r.kind as keyof typeof FIELD]] as unknown[]).push(r.doc);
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

export async function allApproved(db: Db): Promise<ContentBundle> {
  return (await loadApproved(db)).bundle;
}

/** Cấp mã mới: tăng `content_id_seq` trong một câu lệnh nguyên tử, không bao giờ dùng lại. */
export async function allocateId(db: Db, kind: Exclude<ContentKind, 'course'>): Promise<string> {
  const [r] = await db
    .insert(contentIdSeq)
    .values({ kind, next: 2 })
    .onConflictDoUpdate({ target: contentIdSeq.kind, set: { next: sql`${contentIdSeq.next} + 1` } })
    .returning({ next: contentIdSeq.next });
  return `${ID_PREFIX[kind]}${r.next - 1}`;
}
