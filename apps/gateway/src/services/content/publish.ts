import { Readable } from 'node:stream';
import { desc, eq, sql } from 'drizzle-orm';
import {
  HONORIFIC_PAIRS_20, HonorificInterpreter, resolveSituation,
  setContentSource, setLessonMinBuilds, setTestOutMinBuilds, withPublished
} from '@vietlearning/content';
import {
  AuthoringBundleSchema, EXTRA_APP_PAGE_IDS, lessonMinAppBuild, refsMinAppBuild,
  type AuthoringBundle,
  type AuthoringContentKind as ContentKind, type ContentManifest, type SharedPack, type Unit, type UnitPack
} from '@vietlearning/contracts/course';
import type { PublishFailure, PublishResult, ReleasePreview } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { insertAdminAudit, type AdminAuditEntry, type Tx } from '../admin/audit.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { lockContentStorage } from './limits.js';
import { loadApproved, lockReleases } from './repo.js';
import { BUNDLE_FIELDS as FIELD, bundleEntries, collectRefs, exerciseRefs } from './refs.js';
import { mediaFileExists } from './mediaFiles.js';
import { placementBank } from '../placement/placementBank.js';
import { MIN_QUESTIONS_PER_LEVEL } from '../placement/adaptivePlacement.js';
import { labelOf } from './workflow.js';
import { buildAudioMap, createReleaseVersionCache, type AudioMap } from './audioPacks.js';

const { contentEntries, contentReleases } = schema;

type Excluded = PublishResult['excluded'][number];
export type PublishError = PublishFailure['errors'][number];
type ReleaseOptions = {
  actorUserId: string | null;
  now: Date;
  /** `false` khi người gọi không có vai trò `owner`: chặn phát hành nếu `appPages` đổi. */
  canPublishAppPages?: boolean;
  mediaDir?: string;
  audit?: Omit<AdminAuditEntry, 'targetId'>;
  /** Bản đồ âm thanh dựng sẵn (nếu truyền thì bỏ qua `buildAudioMap`). */
  audioMap?: AudioMap;
};
export type PublishOutcome =
  | { ok: true; version: number; excluded: Excluded[]; manifest: ContentManifest }
  | { ok: false; errors: PublishError[] }
  | { ok: false; forbidden: true };

class AppPageOwnerRequiredError extends Error {}

/** Kiểm xem danh sách `appPages` sắp phát hành có khác bản trước không (bỏ qua thứ tự mảng/khóa). */
export function hasAppPageChanges(next: AuthoringBundle, prev: AuthoringBundle | null): boolean {
  const norm = (bundle: AuthoringBundle | null) =>
    [...(bundle?.appPages ?? [])].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  return stableStringify(norm(next)) !== stableStringify(norm(prev));
}

import { sha256, stableStringify } from './hash.js';
export { stableStringify };

async function putPack(blob: BlobStore, json: string): Promise<string> {
  const hash = sha256(json);
  const key = `content/packs/${hash}.json`;
  if (!(await blob.exists(key))) {
    await blob.put(key, Readable.from(Buffer.from(json)), { contentType: 'application/json', maxBytes: Buffer.byteLength(json) + 1 });
  }
  return hash;
}

type Entry = { kind: ContentKind; id: string; doc: unknown };
const key = (kind: ContentKind, id: string) => `${kind}:${id}`;

const EXTRA_APP_PAGE_SET: ReadonlySet<string> = new Set(EXTRA_APP_PAGE_IDS);

/** Lọc chương/bài ngừng dùng (kể cả chương mà mọi bài đều ngừng) để gói phát hành cho mọi bản app đều ẩn chúng. */
export function activeCourseBundle<T extends { course: { id: string; units: readonly Unit[] } }>(bundle: T): T {
  const units = bundle.course.units.flatMap((unit) => {
    if (unit.inactive) return [];
    const lessons = unit.lessons.filter((lesson) => !lesson.inactive);
    if (!lessons.length) return [];
    return lessons.length === unit.lessons.length ? [unit] : [{ ...unit, lessons }];
  });
  return { ...bundle, course: { ...bundle.course, units } };
}

/** Gói ảnh đi theo tham chiếu của từng unit, kể cả từ/âm tiết dùng chung. */
function mediaPacks(bundle: AuthoringBundle) {
  const active = activeCourseBundle(bundle);
  const images = new Map(active.media.map(({ id, file }) => [id, file]));
  const words = new Map(active.words.map(({ id, image }) => [id, image]));
  const syllables = new Map(active.syllables.map(({ id, image }) => [id, image]));
  return new Map(active.course.units.map((unit) => {
    const items: Record<string, string> = {};
    for (const ref of collectRefs('unit', unit)) {
      const id = ref.kind === 'word' ? words.get(ref.id) : ref.kind === 'syllable' ? syllables.get(ref.id) : undefined;
      const file = id && images.get(id);
      if (id && file) items[id] = file;
    }
    return [unit.id, { items }] as const;
  }));
}

/** Chia bundle thành gói theo unit + gói dùng chung. Mục được đúng một unit tham chiếu vào gói unit đó, còn lại vào `shared`. */
export function splitPacks(bundle: AuthoringBundle): { units: Map<string, UnitPack>; shared: SharedPack } {
  const active = activeCourseBundle(bundle);
  const items = new Map<string, Entry>();
  for (const e of bundleEntries(active)) {
    if (e.kind !== 'placement_question' && e.kind !== 'course' && e.kind !== 'unit') items.set(key(e.kind, e.id), e);
  }
  const owners = new Map<string, Set<string>>();
  for (const unit of active.course.units) {
    const stack: { kind: ContentKind; id: string }[] = [
      ...collectRefs('unit', unit),
      ...active.stories.filter((s) => s.unit === unit.id).map((s) => ({ kind: 'story' as const, id: s.id })),
      ...active.dialogues.filter((d) => d.unit === unit.id).map((d) => ({ kind: 'dialogue' as const, id: d.id }))
    ];
    const seen = new Set<string>();
    while (stack.length) {
      const r = stack.pop()!;
      const k = key(r.kind, r.id);
      const item = items.get(k);
      if (!item || seen.has(k)) continue;
      seen.add(k);
      let set = owners.get(k);
      if (!set) owners.set(k, (set = new Set()));
      set.add(unit.id);
      stack.push(...collectRefs(item.kind, item.doc).filter((x) => x.kind !== 'unit'));
    }
  }
  const units = new Map<string, UnitPack>();
  for (const unit of active.course.units) units.set(unit.id, { unit, items: {} });
  const shared: Record<string, unknown[]> = {};
  const sortedKeys = [...items.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const k of sortedKeys) {
    const item = items.get(k)!;
    const own = owners.get(k);
    // App cũ chỉ nhận 4 mã appPages; 2 trang mới đi riêng ở extraAppPages để app cũ bỏ qua mà không rơi cả mảng.
    const field = item.kind === 'app_page' && EXTRA_APP_PAGE_SET.has(item.id)
      ? 'extraAppPages'
      : FIELD[item.kind as keyof typeof FIELD];
    const toShared = !own || own.size !== 1 || (item.kind === 'sentence' && !item.id.startsWith('cs'));
    const bucket = toShared ? shared : ((units.get([...own!][0])!.items as Record<string, unknown[]>));
    (bucket[field] ??= []).push(item.doc);
  }
  if (active.deprecatedLearnerIds) (shared as Record<string, unknown>).deprecatedLearnerIds = active.deprecatedLearnerIds;
  return { units, shared: shared as SharedPack };
}

/**
 * Loại khỏi bản phát hành những gì trỏ tới mục chưa duyệt. Mục/bài/unit đã có ở bản trước thì giữ bản cũ.
 * `exists` = mọi mã có trong kho ở bất kỳ trạng thái nào; tham chiếu tới mã không tồn tại là lỗi, không phải loại trừ.
 */
function filterUnapproved(
  approved: AuthoringBundle,
  exists: Set<string>
): { bundle: AuthoringBundle; excluded: Excluded[] } {
  const excluded: Excluded[] = [];
  const cand: AuthoringBundle = structuredClone(approved);
  const usable = () => {
    const s = new Set<string>(['course:vi-a1']);
    for (const e of bundleEntries(cand)) s.add(key(e.kind, e.id));
    return s;
  };
  const blocked = (refs: { kind: ContentKind; id: string }[], ok: Set<string>) =>
    refs.some((r) => !ok.has(key(r.kind, r.id)) && exists.has(key(r.kind, r.id)));

  // Tiếng Nhập môn vẫn dùng để nghe trong lúc tranh đã có mã nhưng đang chờ duyệt.
  // Giữ tham chiếu hỏng thật để bước kiểm tra bên dưới báo lỗi.
  const approvedMedia = new Set(cand.media.map(({ id }) => id));
  for (const syllable of cand.syllables) {
    const { image } = syllable;
    if (image && !approvedMedia.has(image) && exists.has(key('media', image))) delete syllable.image;
  }

  for (let changed = true; changed; ) {
    changed = false;
    const ok = usable();
    // mục không phải bài: bỏ nếu trỏ tới mục có trong kho nhưng chưa duyệt
    for (const [kind, field] of Object.entries(FIELD) as [keyof typeof FIELD, (typeof FIELD)[keyof typeof FIELD]][]) {
      const list = cand[field] ?? [];
      const kept = list.filter((doc) => {
        if (!blocked(collectRefs(kind, doc), ok)) return true;
        excluded.push({ itemId: doc.id, reason: 'unapproved_ref' });
        return false;
      });
      if (kept.length !== list.length) {
        (cand as unknown as Record<string, unknown>)[field] = kept;
        changed = true;
      }
    }
    // bài và bộ kiểm tra vượt unit
    for (const unit of cand.course.units) {
      const lessons = unit.lessons.filter((l) => {
        if (!blocked(l.exercises.flatMap(exerciseRefs), ok)) return true;
        excluded.push({ unitId: unit.id, lessonId: l.id, reason: 'unapproved_ref' });
        return false;
      });
      if (lessons.length !== unit.lessons.length) {
        unit.lessons = lessons;
        changed = true;
      }
      const testOut = unit.testOut.filter((r) => !blocked(exerciseRefs(r), ok));
      if (testOut.length !== unit.testOut.length) {
        excluded.push({ unitId: unit.id, reason: 'unapproved_ref' });
        unit.testOut = testOut;
        changed = true;
      }
    }
    const before = cand.course.units.length;
    cand.course.units = cand.course.units.filter((u) => {
      if (u.lessons.length > 0) return true;
      excluded.push({ unitId: u.id, reason: 'unapproved_ref' });
      return false;
    });
    if (cand.course.units.length !== before) changed = true;
  }
  return { bundle: cand, excluded };
}

/**
 * Giữ bản cũ: bài đã có trong bản trước mà bản này loại thì lấy lại bản cũ cùng các mục nó cần; unit bị loại hẳn thì lấy
 * cả unit cũ. Mục đã có ở bản này giữ nguyên (không ghi đè).
 */
function restoreFromPrev(cand: AuthoringBundle, prev: AuthoringBundle, wantUnitOrder: string[], excluded: Excluded[]): void {
  const have = new Set(bundleEntries(cand).map((e) => key(e.kind, e.id)));
  const prevEntries = new Map(bundleEntries(prev).map((e) => [key(e.kind, e.id), e] as const));
  const add = (refs: { kind: ContentKind; id: string }[]) => {
    const stack = [...refs];
    while (stack.length) {
      const r = stack.pop()!;
      const k = key(r.kind, r.id);
      if (have.has(k)) continue;
      const e = prevEntries.get(k);
      if (!e || e.kind === 'unit' || e.kind === 'course') continue;
      have.add(k);
      (cand[FIELD[e.kind]] ??= []).push(e.doc as never);
      stack.push(...collectRefs(e.kind, e.doc));
    }
  };
  const byId = new Map(cand.course.units.map((u) => [u.id, u] as const));
  for (const ex of excluded) {
    if (!ex.unitId) continue;
    const old = prev.course.units.find((u) => u.id === ex.unitId);
    if (!old) continue;
    const unit = byId.get(old.id);
    if (!unit) {
      // unit bị loại hẳn: lấy lại cả unit cũ cùng mục nó cần
      const copy = structuredClone(old);
      byId.set(old.id, copy);
      cand.course.units.push(copy);
      add([...old.lessons.flatMap((l) => l.exercises.flatMap(exerciseRefs)), ...old.testOut.flatMap(exerciseRefs)]);
    } else if (ex.lessonId) {
      const at = old.lessons.findIndex((l) => l.id === ex.lessonId);
      if (at >= 0 && !unit.lessons.some((l) => l.id === ex.lessonId)) {
        unit.lessons.splice(Math.min(at, unit.lessons.length), 0, structuredClone(old.lessons[at]));
        add(old.lessons[at].exercises.flatMap(exerciseRefs));
      }
    } else {
      // chỉ bộ kiểm tra vượt unit bị loại: lấy lại bản cũ của bộ đó
      unit.testOut = structuredClone(old.testOut);
      add(old.testOut.flatMap(exerciseRefs));
    }
  }
  // thứ tự unit theo course.unitIds
  const rank = new Map(wantUnitOrder.map((id, i) => [id, i] as const));
  cand.course.units.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
}

export async function latestRelease(db: Db | Tx) {
  const [r] = await db.select().from(contentReleases).orderBy(desc(contentReleases.version)).limit(1);
  return r;
}

/** Chốt nội dung và bản đồ âm thanh cùng số phát hành. */
async function writeRelease(
  tx: Tx,
  blob: BlobStore,
  bundle: AuthoringBundle,
  opts: ReleaseOptions & { rolledBackFrom?: number; audioMap?: AudioMap }
): Promise<ContentManifest> {
  const previous = await latestRelease(tx);
  if (opts.canPublishAppPages === false && hasAppPageChanges(bundle, (previous?.snapshot as AuthoringBundle | undefined) ?? null)) {
    throw new AppPageOwnerRequiredError();
  }
  const version = (previous?.version ?? 0) + 1;
  const active = activeCourseBundle(bundle);
  const { units, shared } = splitPacks(bundle);
  const manifestUnits: ContentManifest['units'] = {};
  let order = 0;
  for (const unit of active.course.units) {
    const hash = await putPack(blob, stableStringify(units.get(unit.id)));
    manifestUnits[unit.id] = {
      hash,
      order: order++,
      lessons: Object.fromEntries(unit.lessons.map((l) => [l.id, lessonMinAppBuild(l)])),
      testOut: refsMinAppBuild(unit.testOut ?? [])
    };
  }
  const sharedHash = await putPack(blob, stableStringify(shared));

  const manifest: ContentManifest = { version, publishedAt: opts.now.toISOString(), units: manifestUnits, shared: { hash: sharedHash } };
  const audioMap = opts.audioMap ?? await buildAudioMap(tx, active);
  await tx.insert(contentReleases).values({
    version,
    publishedAt: opts.now,
    publishedBy: opts.actorUserId,
    manifest,
    rolledBackFrom: opts.rolledBackFrom ?? null,
    snapshot: bundle,
    audioMap
  });
  if (opts.audit) await insertAdminAudit(tx, { ...opts.audit, targetId: String(version) });
  return manifest;
}

const cachedMediaPacks = createReleaseVersionCache(async (db, version) => {
  const [row] = await db.select({ snapshot: contentReleases.snapshot }).from(contentReleases)
    .where(eq(contentReleases.version, version)).limit(1);
  return row ? mediaPacks(row.snapshot as AuthoringBundle) : undefined;
});

export async function releasedMediaPack(db: Db, unitId: string, version?: number) {
  const packs = await cachedMediaPacks(db, version);
  if (!packs) return version === undefined ? undefined : null;
  return packs.get(unitId) ?? (version === undefined ? undefined : null);
}

export async function isReleasedContentPack(db: Db, hash: string): Promise<boolean> {
  const [row] = await db.select({ version: contentReleases.version }).from(contentReleases).where(sql`
    ${contentReleases.manifest}->'shared'->>'hash' = ${hash}
    or exists (
      select 1 from jsonb_each(${contentReleases.manifest}->'units') as unit
      where unit.value->>'hash' = ${hash}
    )
  `).limit(1);
  return row !== undefined;
}

async function removeUnreleasedPacks(tx: Tx, blob: BlobStore): Promise<void> {
  if (!blob.listKeys) return;
  const releases = await tx.select({ manifest: contentReleases.manifest }).from(contentReleases);
  const keep = new Set<string>();
  for (const row of releases) {
    const manifest = row.manifest as ContentManifest;
    keep.add(manifest.shared.hash);
    for (const unit of Object.values(manifest.units)) keep.add(unit.hash);
  }
  try {
    for await (const key of blob.listKeys('content/packs/')) {
      const hash = /^content\/packs\/([a-f0-9]{64})\.json$/.exec(key)?.[1];
      if (hash && !keep.has(hash)) await blob.delete(key);
    }
  } catch (error) {
    console.warn('Failed to clean unreleased content packs:', error instanceof Error ? error.name : 'unknown');
  }
}

async function releaseTransaction<T>(db: Db, blob: BlobStore, run: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      await lockReleases(tx);
      await lockContentStorage(tx);
      // Dọn gói ghi dở của lần phát hành trước.
      await removeUnreleasedPacks(tx, blob);
      return run(tx);
    }, { isolationLevel: 'read committed' });
  } catch (error) {
    // Kiểm lại DB dưới khóa kể cả khi kết quả COMMIT chưa rõ.
    try {
      await db.transaction(async (tx) => {
        await lockReleases(tx);
        await lockContentStorage(tx);
        await removeUnreleasedPacks(tx, blob);
      }, { isolationLevel: 'read committed' });
    } catch (cleanupError) {
      console.warn('Failed to clean unreleased content packs after error:', cleanupError instanceof Error ? cleanupError.name : 'unknown');
    }
    throw error;
  }
}

/** Nạp bản phát hành vào tiến trình Gateway (nguồn nội dung + bảng build tối thiểu). */
export function applyToProcess(bundle: AuthoringBundle, manifest: ContentManifest): void {
  const { placementQuestions: _questions, deprecatedPlacementIds: _ids, ...learnerBundle } = activeCourseBundle(bundle);
  setContentSource(learnerBundle);
  const lessons: Record<string, number> = {};
  const testOut: Record<string, number> = {};
  for (const [unitId, u] of Object.entries(manifest.units)) {
    Object.assign(lessons, u.lessons);
    testOut[unitId] = u.testOut;
  }
  setLessonMinBuilds(lessons);
  setTestOutMinBuilds(testOut);
}

function schemaErrors(bundle: AuthoringBundle): PublishError[] {
  const parsed = AuthoringBundleSchema.safeParse(bundle);
  if (parsed.success) return [];
  return parsed.error.issues.slice(0, 20).map(({ path }) => {
    const [field, index, unitIndex] = path;
    const item = field === 'course'
      ? bundle.course.units[typeof unitIndex === 'number' ? unitIndex : -1] ?? bundle.course
      : (bundle[field as keyof AuthoringBundle] as { id: string }[] | undefined)?.[typeof index === 'number' ? index : -1];
    return {
      from: String(field ?? ''), to: path.join('.'), reason: 'schema',
      ...(typeof item?.id === 'string' && { itemId: item.id }),
    };
  });
}

/** Tính lại bản chụp `a6` của tình huống và nút hội thoại theo cặp xưng hô của chính bản phát hành (tránh client kéo luật A6). */
export function recomputeA6Snapshots(bundle: AuthoringBundle): AuthoringBundle {
  const pairs = withPublished(HONORIFIC_PAIRS_20, bundle.honorificPairs, bundle.deprecatedLearnerIds?.honorificPairs);
  const interpreter = new HonorificInterpreter(pairs);
  const situations = bundle.situations.map((s) => {
    const resolved = resolveSituation(s, pairs);
    const a6 = pairs.some((p) => p.id === resolved.pairId)
      ? resolved
      : { ...resolved, explanationEn: s.a6.explanationEn };
    return stableStringify(s.a6) === stableStringify(a6) ? s : { ...s, a6 };
  });
  const dialogues = bundle.dialogues.map((d) => {
    let changed = false;
    const nodes = d.nodes.map((n) => {
      if (!n.a6 || !n.context) return n;
      const r = interpreter.interpret(n.context);
      const a6 = { speaker: r.speaker, listener: r.listener };
      if (n.a6.speaker === a6.speaker && n.a6.listener === a6.listener) return n;
      changed = true;
      return { ...n, a6 };
    });
    return changed ? { ...d, nodes } : d;
  });
  return { ...bundle, situations, dialogues };
}

async function prepareRelease(db: Db | Tx, assets: { blob: Pick<BlobStore, 'exists'>; mediaDir?: string }) {
  const state = await loadApproved(db);
  const errors: PublishError[] = state.orphanUnits.map((id) => ({ from: 'vi-a1', to: id, reason: 'orphan_unit' as const, itemId: 'vi-a1' }));
  // Kiểm cấu trúc trước khi đọc tham chiếu, để dữ liệu cũ sai cấu trúc vẫn trả được mục cần sửa.
  const invalid = schemaErrors(state.bundle);
  if (invalid.length) return { errors: [...errors, ...invalid] };
  const all = await db.selectDistinct({ kind: contentEntries.kind, id: contentEntries.id }).from(contentEntries);
  const exists = new Set(all.map((r) => key(r.kind as ContentKind, r.id)));
  const prevRow = await latestRelease(db);
  const prev = (prevRow?.snapshot as AuthoringBundle | undefined) ?? null;

  const { bundle: filtered, excluded } = filterUnapproved(state.bundle, exists);
  // unit khai trong course nhưng chưa duyệt
  for (const id of state.missingUnits) excluded.push({ unitId: id, reason: 'unapproved_ref' });
  const wantOrder = state.bundle.course.units.map((u) => u.id);
  const courseRow = (await db.select().from(contentEntries).where(sql`${contentEntries.id} = 'vi-a1' and ${contentEntries.status} = 'approved'`))[0];
  const listedIds: string[] = (courseRow?.doc as { unitIds?: string[] } | undefined)?.unitIds ?? wantOrder;
  if (prev) restoreFromPrev(filtered, prev, listedIds, excluded);
  const bundle = recomputeA6Snapshots(filtered);

  // kiểm cuối: schema, tham chiếu, dạng bài
  const entries = bundleEntries(bundle);
  const bank = placementBank(bundle.placementQuestions, bundle.deprecatedPlacementIds);
  for (let level = 1; level <= 6; level++) {
    if (bank.filter((question) => question.level === level).length < MIN_QUESTIONS_PER_LEVEL) {
      errors.push({ from: 'placement_question', to: String(level), reason: 'placement_pool_too_small', minimum: MIN_QUESTIONS_PER_LEVEL });
    }
  }
  errors.push(...schemaErrors(bundle));
  for (const image of bundle.media) {
    if (!image.file || !(await mediaFileExists(assets.blob, assets.mediaDir, image.file))) {
      errors.push({ from: image.id, to: 'file', reason: 'missing_file', itemId: image.id, label: image.altVi });
    }
  }
  const have = new Set(entries.map((e) => key(e.kind, e.id)));
  for (const e of entries) {
    for (const r of collectRefs(e.kind, e.doc)) {
      if (!have.has(key(r.kind, r.id)) && e.kind !== 'course') {
        errors.push({ from: e.id, to: r.id, reason: 'broken_ref', itemId: e.id, label: labelOf(e.id, e.doc) });
      }
    }
  }
  const traceLetters = new Set(bundle.letters.filter(({ traceGuide }) => traceGuide).map(({ id }) => id));
  for (const unit of activeCourseBundle(bundle).course.units) {
    const groups = [{ id: unit.id, title: unit.title, exercises: unit.testOut }, ...unit.lessons];
    for (const { id, title, exercises } of groups) {
      for (const ref of exercises) {
        if (ref.type === 'traceLetter' && !traceLetters.has(ref.letter)) {
          errors.push({ from: id, to: ref.letter, reason: 'broken_ref', itemId: unit.id, label: title });
        }
      }
    }
  }
  for (const unit of bundle.course.units) {
    for (const lesson of unit.lessons) {
      try {
        lessonMinAppBuild(lesson);
      } catch {
        errors.push({ from: lesson.id, to: lesson.id, reason: 'unknown_exercise_type', itemId: unit.id, label: lesson.title });
      }
    }
    try {
      refsMinAppBuild(unit.testOut ?? []);
    } catch {
      errors.push({ from: unit.id, to: unit.id, reason: 'unknown_exercise_type', itemId: unit.id, label: unit.title });
    }
  }
  return { bundle, prev, entries, excluded: dedupeExcluded(excluded), errors, approved: state.bundle };
}

export async function previewRelease(
  db: Db, assets: { blob: Pick<BlobStore, 'exists'>; mediaDir?: string }
): Promise<ReleasePreview> {
  const { bundle, prev, entries, excluded, errors, approved } = await prepareRelease(db, assets);
  if (!bundle) return { changedUnits: [], added: [], deprecated: [], excluded: [], errors, sharedChanged: false, appPagesChanged: false };
  const oldEntries = prev ? bundleEntries(prev) : [];
  const oldIds = new Set(oldEntries.map((e) => key(e.kind, e.id)));
  const newIds = new Set(entries.map((e) => key(e.kind, e.id)));
  const summary = (entry: Entry) => ({ id: entry.id, label: labelOf(entry.id, entry.doc) });
  const oldUnits = new Map(prev?.course.units.map((unit, index) => [unit.id, { unit, index }]));
  const newUnitIds = new Set(bundle.course.units.map((unit) => unit.id));
  // So cả nội dung bài và các mục nằm trong gói của chủ đề, kể cả khi bản thân bài không đổi.
  const nextPacks = errors.length ? undefined : splitPacks(bundle);
  const oldPacks = prev && splitPacks(prev);
  const changedUnits = bundle.course.units.flatMap((unit, index) => {
    const old = oldUnits.get(unit.id);
    const changed = nextPacks
      ? stableStringify(nextPacks.units.get(unit.id) ?? null) !== stableStringify(oldPacks?.units.get(unit.id) ?? null)
      : stableStringify(unit) !== stableStringify(old?.unit ?? null);
    return changed || old?.index !== index ? [{ id: unit.id, label: unit.title }] : [];
  });
  for (const { unit } of oldUnits.values()) {
    if (!newUnitIds.has(unit.id)) changedUnits.push({ id: unit.id, label: unit.title });
  }
  const approvedItems = new Map(bundleEntries(approved).map((e) => [e.id, labelOf(e.id, e.doc)]));
  const addedOrRemoved = (list: Entry[], ids: Set<string>) =>
    list.filter((e) => e.kind !== 'course' && e.kind !== 'unit' && !ids.has(key(e.kind, e.id))).map(summary);
  return {
    changedUnits,
    added: addedOrRemoved(entries, oldIds),
    deprecated: addedOrRemoved(oldEntries, newIds),
    excluded: excluded.map((e) => {
      const unit = approved.course.units.find((u) => u.id === e.unitId);
      const id = e.itemId ?? e.unitId ?? '';
      return { ...e, label: unit?.lessons.find((l) => l.id === e.lessonId)?.title ?? approvedItems.get(id) ?? id };
    }),
    errors,
    sharedChanged: !!nextPacks && stableStringify(nextPacks.shared) !== stableStringify(oldPacks?.shared ?? {}),
    appPagesChanged: hasAppPageChanges(bundle, prev),
  };
}

export async function publish(db: Db, blob: BlobStore, opts: ReleaseOptions): Promise<PublishOutcome> {
  try {
    const result = await releaseTransaction(db, blob, async (tx) => {
      // Giữ các lần đọc mục đã duyệt nhất quán trong lúc chuẩn bị.
      await tx.execute(sql`lock table ${contentEntries} in share mode`);
      const { bundle, prev, excluded, errors } = await prepareRelease(tx, { blob, mediaDir: opts.mediaDir });
      if (!bundle || errors.length) return { ok: false as const, errors };
      if (opts.canPublishAppPages === false && hasAppPageChanges(bundle, prev)) {
        return { ok: false as const, forbidden: true as const };
      }
      const manifest = await writeRelease(tx, blob, bundle, opts);
      return { ok: true as const, version: manifest.version, excluded, manifest, bundle };
    });
    if (!result.ok) return result;
    const { bundle, ...outcome } = result;
    applyToProcess(bundle, outcome.manifest);
    return outcome;
  } catch (err) {
    if (err instanceof AppPageOwnerRequiredError) return { ok: false, forbidden: true };
    throw err;
  }
}

function dedupeExcluded(list: Excluded[]): Excluded[] {
  const seen = new Set<string>();
  return list.filter((e) => {
    const k = `${e.unitId ?? ''}|${e.lessonId ?? ''}|${e.itemId ?? ''}|${e.reason}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Phát hành lại ảnh chụp (và bản đồ âm thanh) của `toVersion` thành bản mới. */
export async function rollback(
  db: Db,
  blob: BlobStore,
  toVersion: number,
  opts: ReleaseOptions
): Promise<{ ok: true; version: number } | { ok: false; error: 'not_found' }> {
  const result = await releaseTransaction(db, blob, async (tx) => {
    const [row] = await tx.select().from(contentReleases).where(eq(contentReleases.version, toVersion));
    if (!row) return null;
    const bundle = row.snapshot as AuthoringBundle;
    const manifest = await writeRelease(tx, blob, bundle, {
      ...opts,
      rolledBackFrom: toVersion,
      audioMap: row.audioMap as AudioMap,
    });
    return { bundle, manifest };
  });
  if (!result) return { ok: false, error: 'not_found' };
  applyToProcess(result.bundle, result.manifest);
  return { ok: true, version: result.manifest.version };
}

/** Bản phát hành mới nhất (hoặc undefined). */
export async function latestManifest(db: Db): Promise<ContentManifest | undefined> {
  return (await latestRelease(db))?.manifest as ContentManifest | undefined;
}

/** Lúc khởi động: nạp bản phát hành mới nhất vào tiến trình. Chưa có bản nào thì giữ bản mang sẵn. */
export async function loadLatestIntoProcess(db: Db): Promise<number | null> {
  const row = await latestRelease(db);
  if (!row) return null;
  applyToProcess(row.snapshot as AuthoringBundle, row.manifest as ContentManifest);
  return row.version;
}
