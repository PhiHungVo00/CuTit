import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { BUNDLED, BUNDLED_PITCH_REFERENCES, CULTURE_CARDS, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, ROLEPLAY_SCENARIOS, TONE_SETS } from '@vietlearning/content';
import { PLACEMENT_QUESTIONS } from '@vietlearning/content/placement-server';
import { APP_PAGES, appPageBaseHash, isGuardedAppPage } from '@vietlearning/content/pages';
import { AppPageSchema, draftSchemaFor, hasReviewedField, schemaFor, type AuthoringContentKind as ContentKind, type Unit } from '@vietlearning/contracts/course';
import type { ContentWriteErrorSchema } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { validationIssues } from '../../lib/validationIssues.js';
import type { Tx } from '../admin/audit.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { entryHash } from './hash.js';
import { mediaFileExists } from './mediaFiles.js';
import { allocateId, lockContentWrite, lockReleases, type EntryRow } from './repo.js';
import { BUNDLE_FIELDS, bundleEntries, collectRefs } from './refs.js';

export { entryHash } from './hash.js';

const { contentEntries, contentReleases } = schema;
type Origin = EntryRow['origin'];

/** Lỗi nghiệp vụ của luồng soạn/duyệt; route đổi thành phản hồi HTTP. */
export class WorkflowError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: z.infer<typeof ContentWriteErrorSchema>['error'],
    readonly extra: Record<string, unknown> = {}
  ) {
    super(code);
  }
}

/** Bỏ dấu để tìm: NFD, bỏ dấu kết hợp, `đ` → `d`, chữ thường. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}

/** Nhãn ngắn của một mục (từ/tiêu đề/văn bản) để hiện trong danh sách. */
export function labelOf(id: string, doc: unknown): string {
  const d = (doc ?? {}) as Record<string, unknown>;
  const page = APP_PAGES.find((item) => item.id === id);
  if (page) return page.vi.title ?? page.vi.termsTitle ?? id;
  // Câu: ghép từ theo đáp án đầu (tiếng Việt), đừng rơi xuống `translation` tiếng Anh.
  if (Array.isArray(d.tokens)) {
    const tokens = d.tokens as { text?: string }[];
    const order = (d.accepted as number[][] | undefined)?.[0];
    const joined = (order ? order.map((i) => tokens[i]) : tokens).map((t) => t?.text ?? '').join(' ').trim();
    if (joined) return joined;
  }
  for (const k of ['vi', 'title', 'scene', 'text', 'glyph', 'translation', 'syllable', 'ipa', 'altVi', 'relationName', 'north', 'prompt', 'base', 'name']) if (typeof d[k] === 'string' && d[k]) return d[k] as string;
  return id;
}

export const matches = (row: Pick<EntryRow, 'id' | 'doc'>, q: string): boolean => {
  const needle = fold(q);
  return fold(row.id).includes(needle) || strings(row.doc).some((s) => fold(s).includes(needle));
};

async function existingIds(db: Db | Tx, refs: { kind: ContentKind; id: string }[]): Promise<Set<string>> {
  const ids = [...new Set(refs.map((r) => r.id))];
  if (!ids.length) return new Set();
  const rows = await db.selectDistinct({ id: contentEntries.id, kind: contentEntries.kind }).from(contentEntries).where(inArray(contentEntries.id, ids));
  return new Set(rows.map((r) => `${r.kind}:${r.id}`));
}

/** Tham chiếu trỏ tới mã không có trong kho (ở bất kỳ trạng thái nào) ⇒ 422 broken_ref. */
async function assertRefs(db: Db | Tx, kind: ContentKind, id: string, doc: unknown): Promise<void> {
  const refs = collectRefs(kind, doc);
  const have = await existingIds(db, refs);
  const broken = refs.filter((r) => !have.has(`${r.kind}:${r.id}`) && !(r.kind === kind && r.id === id));
  if (broken.length) throw new WorkflowError(422, 'broken_ref', { refs: broken.map((r) => ({ from: id, to: r.id })) });
}

/** Máy chủ đặt `id` và `reviewed` trước khi kiểm lại bằng schema đầy đủ. */
function checkedDoc(kind: ContentKind, id: string, input: unknown): Record<string, unknown> {
  const draft = draftSchemaFor(kind).safeParse(input, { reportInput: true });
  if (!draft.success) throw new WorkflowError(422, 'schema', { issues: validationIssues(draft.error) });
  const doc: Record<string, unknown> = { ...(draft.data as Record<string, unknown>), id };
  if (hasReviewedField(kind)) doc.reviewed = kind === 'media';
  const full = schemaFor(kind).safeParse(doc, { reportInput: true });
  if (!full.success) throw new WorkflowError(422, 'schema', { issues: validationIssues(full.error) });
  if (kind === 'app_page') {
    const page = AppPageSchema.parse(full.data);
    const base = APP_PAGES.find((item) => item.id === id)!;
    const issues = (['vi', 'en'] as const).flatMap((lang) => Object.keys(page[lang])
      .filter((key) => !Object.hasOwn(base[lang], key))
      .map((key) => ({ code: 'custom', path: [lang, key], message: 'Unknown page message' })));
    if (issues.length) throw new WorkflowError(422, 'schema', { issues });
    const { baseHash: _ignored, ...rest } = page;
    void _ignored;
    return isGuardedAppPage(id) ? { ...rest, baseHash: appPageBaseHash(base) } : rest;
  }
  return full.data as Record<string, unknown>;
}

const revisions = (db: Db | Tx, id: string) => db.select().from(contentEntries).where(eq(contentEntries.id, id)).orderBy(desc(contentEntries.rev));
/**
 * Đọc để SỬA: khóa các bản của mục rồi mới đọc lại. Hai quản trị viên cùng xử lý một mục thì người sau chờ, đọc thấy kết quả của
 * người trước và nhận 409. Phải là hai câu lệnh: READ COMMITTED chỉ thấy bản mới chèn ở câu lệnh sau khi có khóa.
 */
async function lockedRevisions(tx: Tx, id: string) {
  await lockContentWrite(tx);
  await tx.select({ rev: contentEntries.rev }).from(contentEntries).where(eq(contentEntries.id, id)).orderBy(asc(contentEntries.rev)).for('update');
  return revisions(tx, id);
}
const editingOf = (rows: EntryRow[]) => rows.find((r) => r.status === 'draft' || r.status === 'in_review');
const currentOf = (rows: EntryRow[]) => editingOf(rows) ?? rows.find((row) => row.status === 'approved')
  ?? rows.find((row) => row.status === 'rejected') ?? rows[0];

function approvalFields(kind: ContentKind, actorUserId: string, now: Date) {
  return kind === 'media'
    ? { status: 'approved' as const, reviewedBy: actorUserId, reviewedAt: now }
    : { status: 'draft' as const };
}

type MediaDeps = { blob: Pick<BlobStore, 'exists'>; mediaDir?: string };

function assertFresh(row: EntryRow, baseRev: number | undefined, baseHash: string) {
  const hash = entryHash(row);
  if ((baseRev !== undefined && row.rev !== baseRev) || hash !== baseHash) {
    throw new WorkflowError(409, 'stale', { currentRev: row.rev, currentHash: hash });
  }
}

/** Chấp nhận thêm bản mới nhất khi bị từ chối vì phản hồi reject trả bản `rejected` làm `current`, còn GET trả theo `listCurrent`. */
function isLatestRejected(latest: EntryRow, baseRev: number | undefined, baseHash: string): boolean {
  return latest.status === 'rejected' && (baseRev === undefined || latest.rev === baseRev) && entryHash(latest) === baseHash;
}

async function assertMediaFile(kind: ContentKind, doc: unknown, deps: MediaDeps) {
  if (kind !== 'media') return;
  const file = (doc as { file?: unknown }).file;
  if (file === undefined) return;
  if (typeof file !== 'string' || !(await mediaFileExists(deps.blob, deps.mediaDir, file))) {
    throw new WorkflowError(422, 'missing_file', { file });
  }
}

export async function createItem(db: Db, input: { kind: Exclude<ContentKind, 'course'>; doc: unknown; actorUserId: string; now: Date } & MediaDeps): Promise<EntryRow> {
  if (input.kind === 'app_page' || input.kind === 'pitch_reference') throw new WorkflowError(409, 'bad_state');
  return db.transaction(async (tx) => {
    const id = await allocateId(tx as unknown as Db, input.kind);
    // Chặn xóa giữa lúc đọc các đích tham chiếu và lúc ghi mục mới.
    await lockContentWrite(tx);
    const doc = checkedDoc(input.kind, id, input.doc);
    await assertRefs(tx, input.kind, id, doc);
    await assertMediaFile(input.kind, doc, input);
    const [row] = await tx
      .insert(contentEntries)
      .values({ id, kind: input.kind, rev: 1, origin: 'manual', doc, editedBy: input.actorUserId, editedAt: input.now,
        ...approvalFields(input.kind, input.actorUserId, input.now) })
      .returning();
    return row;
  });
}

/**
 * Lưu tranh thành bản đã duyệt — trừ khi đổi tệp của tranh đã duyệt: khi đó tạo bản nháp mới (chưa phát hành).
 * Với nội dung khác, cập nhật bản đang sửa (bản chờ duyệt về lại nháp) hoặc tạo bản nháp mới.
 * `baseRev` và `baseHash` phải khớp bản hiện tại (`listCurrent`), hoặc bản mới nhất khi bản đó là `rejected` (vì phản hồi reject trả bản `rejected`), lệch ⇒ 409 stale.
 */
export async function updateItem(tx: Tx, id: string, input: { doc: unknown; baseRev: number; baseHash: string; actorUserId: string; now: Date } & MediaDeps): Promise<EntryRow> {
  const rows = await lockedRevisions(tx, id);
  if (!rows.length) throw new WorkflowError(404, 'not_found');
  const latest = rows[0];
  const editing = editingOf(rows);
  const existingApproved = rows.find((row) => row.status === 'approved');
  // Khớp đúng thứ tự ưu tiên của `listCurrent`: draft/in_review > approved > rejected > superseded (mới nhất).
  const current = currentOf(rows);
  if (!isLatestRejected(latest, input.baseRev, input.baseHash)) assertFresh(current, input.baseRev, input.baseHash);
  const kind = latest.kind as ContentKind;
  const doc = checkedDoc(kind, id, input.doc);
  assertLessonsRetained(kind, doc, current.doc, existingApproved?.doc);
  await assertRefs(tx, kind, id, doc);
  await assertMediaFile(kind, doc, input);
  // Tranh: chỉ tự duyệt khi sửa bản đã duyệt mà không đổi tệp. Đổi tệp, đang có bản nháp/chờ duyệt/từ chối ⇒ giữ nháp để duyệt lại.
  const mediaNeedsReview = kind === 'media' && (Boolean(editing) || latest.status === 'rejected' ||
    (Boolean(existingApproved) && (doc.file as string | undefined) !== (existingApproved!.doc as { file?: string }).file));
  const approval = mediaNeedsReview ? { status: 'draft' as const } : approvalFields(kind, input.actorUserId, input.now);
  const superseded = approval.status === 'approved' ? existingApproved : undefined;
  const publication = superseded ? { deprecated: superseded.deprecated } : {};
  if (approval.status === 'approved') {
    await tx.update(contentEntries).set({ status: 'superseded' })
      .where(and(eq(contentEntries.id, id), eq(contentEntries.status, 'approved')));
  }
  const savedDoc = kind === 'media' && approval.status === 'draft' && hasReviewedField(kind) ? { ...doc, reviewed: false } : doc;
  if (editing) {
    const [row] = await tx
      .update(contentEntries)
      .set({ doc: savedDoc, ...approval, ...publication, editedBy: input.actorUserId, editedAt: input.now, rejectReason: null })
      .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, editing.rev)))
      .returning();
    return row;
  }
  const [row] = await tx
    .insert(contentEntries)
    .values({ id, kind, rev: latest.rev + 1, origin: 'manual', doc: savedDoc, editedBy: input.actorUserId, editedAt: input.now,
      ...approval, ...publication })
    .returning();
  return row;
}

async function editingFor(tx: Tx, id: string, want: 'draft' | 'in_review', baseHash: string): Promise<EntryRow> {
  const rows = await lockedRevisions(tx, id);
  if (!rows.length) throw new WorkflowError(404, 'not_found');
  const editing = editingOf(rows);
  if (!editing || editing.status !== want) {
    throw new WorkflowError(409, 'bad_state', { status: editing?.status ?? rows[0].status });
  }
  assertFresh(rows[0], rows[0].rev, baseHash);
  return editing;
}

export async function submitItem(tx: Tx, id: string, actorUserId: string, now: Date, baseHash: string): Promise<EntryRow> {
  const e = await editingFor(tx, id, 'draft', baseHash);
  const [row] = await tx
    .update(contentEntries)
    .set({ status: 'in_review', editedAt: now, editedBy: e.editedBy ?? actorUserId })
    .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, e.rev)))
    .returning();
  return row;
}

/** Duyệt: bản `approved` cũ → `superseded`, bản này → `approved` với `doc.reviewed = true`. Chỉ chủ app (`selfReview`) được duyệt bài mình sửa. */
export async function approveItem(tx: Tx, id: string, reviewerId: string, now: Date, baseHash: string, deps: MediaDeps, selfReview = false): Promise<EntryRow> {
  const e = await editingFor(tx, id, 'in_review', baseHash);
  if (!selfReview && e.editedBy === reviewerId) throw new WorkflowError(403, 'self_review');
  const kind = e.kind as ContentKind;
  await assertRefs(tx, kind, id, e.doc);
  await assertMediaFile(kind, e.doc, deps);
  const [previousApproved] = await tx
    .select({ deprecated: contentEntries.deprecated })
    .from(contentEntries)
    .where(and(eq(contentEntries.id, id), eq(contentEntries.status, 'approved')));
  await tx.update(contentEntries).set({ status: 'superseded' }).where(and(eq(contentEntries.id, id), eq(contentEntries.status, 'approved')));
  const doc = hasReviewedField(kind) ? { ...(e.doc as object), reviewed: true } : e.doc;
  const deprecated = Boolean(e.deprecated || previousApproved?.deprecated);
  const [row] = await tx
    .update(contentEntries)
    .set({ status: 'approved', doc, reviewedBy: reviewerId, reviewedAt: now, rejectReason: null, deprecated })
    .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, e.rev)))
    .returning();
  return row;
}

export async function rejectItem(tx: Tx, id: string, reviewerId: string, reason: string, now: Date, baseHash: string): Promise<EntryRow> {
  const e = await editingFor(tx, id, 'in_review', baseHash);
  const [row] = await tx
    .update(contentEntries)
    .set({ status: 'rejected', reviewedBy: reviewerId, reviewedAt: now, rejectReason: reason })
    .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, e.rev)))
    .returning();
  return row;
}

const BUNDLED_LEARNER_IDS: Partial<Record<ContentKind, ReadonlySet<string>>> = {
  roleplay_scenario: new Set(ROLEPLAY_SCENARIOS.map((item) => item.id)),
  culture_card: new Set(CULTURE_CARDS.map((item) => item.id)),
  honorific_pair: new Set(HONORIFIC_PAIRS_20.map((item) => item.id)),
  dialect_entry: new Set(DIALECT_DICTIONARY.map((item) => item.id)),
  placement_question: new Set(PLACEMENT_QUESTIONS.map((item) => item.id)),
  tone_set: new Set(TONE_SETS.map((item) => item.id)),
  pitch_reference: new Set(BUNDLED_PITCH_REFERENCES.map((item) => item.id)),
};
const bundledEntries = new Set(bundleEntries(BUNDLED).map(({ kind, id }) => `${kind}:${id}`));
const bundledLessons = new Set(BUNDLED.course.units.flatMap((unit) => unit.lessons.map(({ id }) => id)));
const fixedKind = (kind: ContentKind) => kind === 'course' || kind === 'app_page' || kind === 'pitch_reference';

/** Lưu bản nháp và nhận bản nhập phải giữ mã bài hiện tại. Xóa qua thao tác riêng hoặc đặt inactive. */
export function assertLessonsRetained(kind: ContentKind, next: unknown, ...previous: unknown[]): void {
  if (kind !== 'unit') return;
  const ids = new Set((next as Unit).lessons.map(({ id }) => id));
  const removed = previous.flatMap((doc) => (doc as Unit | undefined)?.lessons ?? []).filter(({ id }) => !ids.has(id));
  if (removed.length) throw new WorkflowError(409, 'bad_state', { refs: removed.map(({ id }) => ({ from: (next as Unit).id, to: id })) });
}

/** Mục đã từng nằm trong một bản phát hành nào chưa (mục gốc nội dung người học luôn coi như đã phát hành). */
export async function everPublished(tx: Tx | Db, kind: ContentKind, id: string): Promise<boolean> {
  if (BUNDLED_LEARNER_IDS[kind]?.has(id) || bundledEntries.has(`${kind}:${id}`)) return true;
  if (kind === 'course') return true;
  if (kind === 'unit') {
    // Chỉ tính chương thực sự đã phát hành trong manifest.units (bỏ qua chương inactive nằm trong snapshot).
    const rows = await tx.select({ v: contentReleases.version }).from(contentReleases)
      .where(sql`jsonb_typeof(${contentReleases.manifest} -> 'units') = 'object' and jsonb_exists(${contentReleases.manifest} -> 'units', ${id})`)
      .limit(1);
    return rows.length > 0;
  }
  const probe = JSON.stringify([{ id }]);
  const target = sql`${contentReleases.snapshot} -> ${BUNDLE_FIELDS[kind]}::text`;
  const rows = await tx.select({ v: contentReleases.version }).from(contentReleases).where(sql`${target} @> ${probe}::jsonb`).limit(1);
  return rows.length > 0;
}

async function releasedLessons(db: Db | Tx, lessonIds: string[]): Promise<Set<string>> {
  const published = new Set(lessonIds.filter((id) => bundledLessons.has(id)));
  const candidates = lessonIds.filter((id) => !published.has(id));
  if (!candidates.length) return published;
  // Chỉ quét manifest.units để bài inactive (chỉ nằm trong snapshot) không bị tính nhầm là đã phát hành.
  const rows = await db.select({ id: sql<string>`distinct lesson.id` }).from(contentReleases)
    .innerJoin(sql`lateral jsonb_each(case when jsonb_typeof(${contentReleases.manifest} -> 'units') = 'object' then ${contentReleases.manifest} -> 'units' else '{}'::jsonb end) as unit`, sql`true`)
    .innerJoin(sql`lateral jsonb_object_keys(case when jsonb_typeof(unit.value -> 'lessons') = 'object' then unit.value -> 'lessons' else '{}'::jsonb end) as lesson(id)`, sql`true`)
    .where(inArray(sql`lesson.id`, candidates));
  for (const { id } of rows) published.add(id);
  return published;
}

async function referencingItems(db: Db | Tx, id: string, kind: ContentKind): Promise<{ from: string; to: string; label: string }[]> {
  const rows = await db.select().from(contentEntries)
    .where(inArray(contentEntries.status, ['approved', 'draft', 'in_review', 'rejected']));
  const latestRev = new Map<string, number>();
  for (const row of rows) {
    const prev = latestRev.get(row.id) ?? 0;
    if (row.rev > prev) latestRev.set(row.id, row.rev);
  }
  const activeRows = rows.filter((row) => row.status !== 'rejected' || row.rev === latestRev.get(row.id));
  const users = new Map<string, string>();
  for (const row of activeRows) {
    if (row.id === id) continue;
    const refs: { kind: ContentKind; id: string }[] = collectRefs(row.kind as ContentKind, row.doc);
    if (row.kind === 'unit') {
      const { lessons, testOut } = row.doc as Unit;
      for (const lesson of lessons) if (lesson.roleplay) refs.push({ kind: 'roleplay_scenario', id: lesson.roleplay });
      for (const ref of [...testOut, ...lessons.flatMap((lesson) => lesson.exercises)]) {
        if (ref.type === 'pronoun') refs.push({ kind: 'honorific_pair', id: ref.pair });
        if (ref.type === 'dialect') refs.push({ kind: 'dialect_entry', id: ref.entry });
      }
    }
    if (refs.some((ref) => ref.id === id && ref.kind === kind) && !users.has(row.id)) {
      users.set(row.id, labelOf(row.id, row.doc));
    }
  }
  return [...users.entries()].map(([from, label]) => ({ from, to: id, label }));
}

export async function deletionStatus(db: Db, id: string) {
  const row = currentOf(await revisions(db, id));
  if (!row) throw new WorkflowError(404, 'not_found');
  const kind = row.kind as ContentKind;
  const lessons = kind === 'unit' ? (row.doc as Unit).lessons.map((lesson) => lesson.id) : [];
  const published = await releasedLessons(db, lessons);
  const isFixed = fixedKind(kind);
  const isPublished = isFixed ? false : await everPublished(db, kind, id);
  const canDeleteItem = !isFixed && !isPublished;
  const blockedBy = canDeleteItem ? await referencingItems(db, id, kind) : [];
  const reason = isFixed ? 'fixed' as const
    : isPublished ? 'published' as const
    : blockedBy.length > 0 ? 'in_use' as const
    : undefined;
  return {
    item: canDeleteItem,
    lessons: lessons.filter((lessonId) => !published.has(lessonId)),
    ...(reason ? { reason } : {}),
    ...(canDeleteItem ? { blockedBy } : {}),
  };
}

async function lockDeletion(tx: Tx) {
  // Cùng thứ tự với phát hành. Khóa mục trước khi đọc lịch sử và tham chiếu,
  // bao gồm cả giao dịch đang thêm tham chiếu bằng sửa mục khác hoặc nhập tệp.
  await lockReleases(tx);
  await tx.execute(sql`lock table ${contentEntries} in exclusive mode`);
}

async function removeItem(tx: Tx, id: string, kind: ContentKind) {
  const blockers = await referencingItems(tx, id, kind);
  if (blockers.length) {
    throw new WorkflowError(409, 'in_use', { refs: blockers.map(({ from, to }) => ({ from, to })) });
  }
  await tx.delete(contentEntries).where(eq(contentEntries.id, id));
}

export type DeletedItem = { label: string; doc: unknown };

export async function deleteUnreleasedItem(tx: Tx, id: string, baseHash: string): Promise<DeletedItem> {
  await lockDeletion(tx);
  const rows = await revisions(tx, id);
  const current = currentOf(rows);
  if (!current) throw new WorkflowError(404, 'not_found');
  const kind = current.kind as ContentKind;
  if (fixedKind(kind) || await everPublished(tx, kind, id)) throw new WorkflowError(409, 'bad_state');
  const matchesLatestRejected = isLatestRejected(rows[0], undefined, baseHash);
  if (!matchesLatestRejected) assertFresh(current, undefined, baseHash);
  const target = matchesLatestRejected ? rows[0] : current;
  await removeItem(tx, id, kind);
  return { label: labelOf(id, target.doc), doc: target.doc };
}

export async function deleteUnreleasedLesson(tx: Tx, unitId: string, lessonId: string, baseHash: string): Promise<DeletedItem> {
  await lockDeletion(tx);
  const rows = await revisions(tx, unitId);
  const current = currentOf(rows);
  if (!current || current.kind !== 'unit') throw new WorkflowError(404, 'not_found');
  if ((await releasedLessons(tx, [lessonId])).has(lessonId)) throw new WorkflowError(409, 'bad_state');
  const matchesLatestRejected = isLatestRejected(rows[0], undefined, baseHash);
  if (!matchesLatestRejected) assertFresh(current, undefined, baseHash);
  const target = matchesLatestRejected ? rows[0] : current;
  const removed = (target.doc as Unit).lessons.find(({ id }) => id === lessonId);
  if (!removed) throw new WorkflowError(404, 'not_found');
  for (const row of rows) {
    const unit = row.doc as Unit;
    const lessons = unit.lessons.filter(({ id }) => id !== lessonId);
    if (lessons.length === unit.lessons.length) continue;
    await tx.update(contentEntries).set({ doc: { ...unit, lessons } })
      .where(and(eq(contentEntries.id, unitId), eq(contentEntries.rev, row.rev)));
  }
  return { label: removed.title || lessonId, doc: removed };
}

export type DeprecateResult = { removed: true; label: string; doc: unknown } | { removed: false; row: EntryRow };

/**
 * Ngừng dùng. Mục đã phát hành: đánh dấu `deprecated` ở bản đã duyệt và bản đang sửa (nếu có) để bản nháp không bị giấu
 * và bản phát hành sau bỏ nó (người học vẫn giữ thẻ ôn). Mục chưa từng phát hành: xóa hẳn mọi bản, trừ khi mục khác còn trỏ tới nó (409 in_use).
 */
export async function deprecateItem(tx: Tx, id: string, baseHash: string): Promise<DeprecateResult> {
  await lockDeletion(tx);
  const rows = await revisions(tx, id);
  if (!rows.length) throw new WorkflowError(404, 'not_found');
  const current = currentOf(rows);
  const kind = current.kind as ContentKind;
  if (fixedKind(kind)) {
    throw new WorkflowError(409, 'bad_state', { status: current.status });
  }
  const matchesLatestRejected = isLatestRejected(rows[0], undefined, baseHash);
  if (!matchesLatestRejected) assertFresh(current, undefined, baseHash);
  if (!(await everPublished(tx, kind, id))) {
    const target = matchesLatestRejected ? rows[0] : current;
    await removeItem(tx, id, kind);
    return { removed: true, label: labelOf(id, target.doc), doc: target.doc };
  }
  const approved = rows.find((r) => r.status === 'approved');
  if (!approved) throw new WorkflowError(409, 'bad_state', { status: current.status });
  const editing = editingOf(rows);
  const [updatedApproved] = await tx
    .update(contentEntries)
    .set({ deprecated: true })
    .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, approved.rev)))
    .returning();
  if (editing) {
    const [updatedEditing] = await tx
      .update(contentEntries)
      .set({ deprecated: true })
      .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, editing.rev)))
      .returning();
    return { removed: false, row: updatedEditing };
  }
  return { removed: false, row: updatedApproved };
}

/**
 * Dùng lại mục đã ngừng dùng (chỉ reviewer/owner). Gỡ cờ `deprecated` trên cả bản đã duyệt lẫn bản đang sửa (nếu có)
 * để bản phát hành sau đưa mục trở lại; giữ nguyên trạng thái duyệt và lịch sử phiên bản.
 */
export async function restoreItem(tx: Tx, id: string, baseHash: string): Promise<EntryRow> {
  await lockDeletion(tx);
  const rows = await revisions(tx, id);
  if (!rows.length) throw new WorkflowError(404, 'not_found');
  const current = currentOf(rows);
  const kind = current.kind as ContentKind;
  if (fixedKind(kind)) {
    throw new WorkflowError(409, 'bad_state', { status: current.status });
  }
  const matchesLatestRejected = isLatestRejected(rows[0], undefined, baseHash);
  if (!matchesLatestRejected) assertFresh(current, undefined, baseHash);
  const approved = rows.find((r) => r.status === 'approved');
  const editing = editingOf(rows);
  if (!current.deprecated && !approved?.deprecated) {
    throw new WorkflowError(409, 'bad_state', { status: current.status });
  }
  let updatedApproved: EntryRow | undefined;
  if (approved) {
    [updatedApproved] = await tx
      .update(contentEntries)
      .set({ deprecated: false })
      .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, approved.rev)))
      .returning();
  }
  if (editing) {
    const [updatedEditing] = await tx
      .update(contentEntries)
      .set({ deprecated: false })
      .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, editing.rev)))
      .returning();
    return updatedEditing;
  }
  if (updatedApproved) return updatedApproved;
  const [updatedCurrent] = await tx
    .update(contentEntries)
    .set({ deprecated: false })
    .where(and(eq(contentEntries.id, id), eq(contentEntries.rev, current.rev)))
    .returning();
  return updatedCurrent;
}

export { revisions };
