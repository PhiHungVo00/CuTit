import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { desc, eq, sql } from 'drizzle-orm';
import {
  setContentSource, setLessonMinBuilds, setTestOutMinBuilds, type ContentBundle
} from '@vietlearning/content';
import {
  ContentBundleSchema, lessonMinAppBuild, refsMinAppBuild,
  type ContentKind, type ContentManifest, type SharedPack, type UnitPack
} from '@vietlearning/contracts/course';
import type { PublishResult } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { loadApproved } from './repo.js';
import { bundleEntries, collectRefs, exerciseRefs } from './refs.js';

const { contentEntries, contentReleases } = schema;

type Excluded = PublishResult['excluded'][number];
export interface PublishError {
  from: string;
  to: string;
  reason: 'broken_ref' | 'schema' | 'orphan_unit' | 'unknown_exercise_type';
}
export type PublishOutcome =
  | { ok: true; version: number; excluded: Excluded[]; manifest: ContentManifest }
  | { ok: false; errors: PublishError[] };

/** JSON ổn định: khóa sắp xếp, không khoảng trắng — cùng nội dung luôn cùng băm. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function blobExists(blob: BlobStore, key: string): Promise<boolean> {
  const got = await blob.get(key, { start: 0, end: 0 });
  if (!got) return false;
  for await (const _ of got.stream); // đọc hết để đóng dòng chảy
  return true;
}

async function putPack(blob: BlobStore, json: string): Promise<string> {
  const hash = sha256(json);
  const key = `content/packs/${hash}.json`;
  if (!(await blobExists(blob, key))) {
    await blob.put(key, Readable.from(Buffer.from(json)), { contentType: 'application/json', maxBytes: Buffer.byteLength(json) + 1 });
  }
  return hash;
}

type Entry = { kind: ContentKind; id: string; doc: unknown };
const key = (kind: ContentKind, id: string) => `${kind}:${id}`;

const FIELD = {
  word: 'words', sentence: 'sentences', letter: 'letters', rime: 'rimes', syllable: 'syllables', media: 'media',
  situation: 'situations', story: 'stories', dialogue: 'dialogues'
} as const;

/** Chia bundle thành gói theo unit + gói dùng chung. Mục được đúng một unit tham chiếu vào gói unit đó, còn lại vào `shared`. */
export function splitPacks(bundle: ContentBundle): { units: Map<string, UnitPack>; shared: SharedPack } {
  const items = new Map<string, Entry>();
  for (const e of bundleEntries(bundle)) if (e.kind !== 'course' && e.kind !== 'unit') items.set(key(e.kind, e.id), e);
  const owners = new Map<string, Set<string>>();
  for (const unit of bundle.course.units) {
    const stack: { kind: ContentKind; id: string }[] = [
      ...collectRefs('unit', unit),
      ...bundle.stories.filter((s) => s.unit === unit.id).map((s) => ({ kind: 'story' as const, id: s.id })),
      ...bundle.dialogues.filter((d) => d.unit === unit.id).map((d) => ({ kind: 'dialogue' as const, id: d.id }))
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
  for (const unit of bundle.course.units) units.set(unit.id, { unit, items: {} });
  const shared: Record<string, unknown[]> = {};
  const sortedKeys = [...items.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const k of sortedKeys) {
    const item = items.get(k)!;
    const own = owners.get(k);
    const field = FIELD[item.kind as keyof typeof FIELD];
    const toShared = !own || own.size !== 1 || (item.kind === 'sentence' && !item.id.startsWith('cs'));
    const bucket = toShared ? shared : ((units.get([...own!][0])!.items as Record<string, unknown[]>));
    (bucket[field] ??= []).push(item.doc);
  }
  return { units, shared: shared as SharedPack };
}

/**
 * Loại khỏi bản phát hành những gì trỏ tới mục chưa duyệt. Mục/bài/unit đã có ở bản trước thì giữ bản cũ.
 * `exists` = mọi mã có trong kho ở bất kỳ trạng thái nào; tham chiếu tới mã không tồn tại là lỗi, không phải loại trừ.
 */
function filterUnapproved(
  approved: ContentBundle,
  exists: Set<string>
): { bundle: ContentBundle; excluded: Excluded[] } {
  const excluded: Excluded[] = [];
  const cand: ContentBundle = structuredClone(approved);
  const usable = () => {
    const s = new Set<string>(['course:vi-a1']);
    for (const e of bundleEntries(cand)) s.add(key(e.kind, e.id));
    return s;
  };
  const blocked = (refs: { kind: ContentKind; id: string }[], ok: Set<string>) =>
    refs.some((r) => !ok.has(key(r.kind, r.id)) && exists.has(key(r.kind, r.id)));

  for (let changed = true; changed; ) {
    changed = false;
    const ok = usable();
    // mục không phải bài: bỏ nếu trỏ tới mục có trong kho nhưng chưa duyệt
    for (const [kind, field] of Object.entries(FIELD) as [keyof typeof FIELD, (typeof FIELD)[keyof typeof FIELD]][]) {
      const list = cand[field] as { id: string }[];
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
function restoreFromPrev(cand: ContentBundle, prev: ContentBundle, wantUnitOrder: string[], excluded: Excluded[]): void {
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
      (cand[FIELD[e.kind as keyof typeof FIELD]] as unknown[]).push(e.doc);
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

async function latestRelease(db: Db) {
  const [r] = await db.select().from(contentReleases).orderBy(desc(contentReleases.version)).limit(1);
  return r;
}

/** Ghi bản phát hành từ một bundle đã kiểm: gói vào kho tệp, dòng vào DB, nạp vào tiến trình Gateway. */
async function writeRelease(
  db: Db,
  blob: BlobStore,
  bundle: ContentBundle,
  opts: { actorUserId: string | null; now: Date; rolledBackFrom?: number; audioMap?: unknown }
): Promise<{ version: number; manifest: ContentManifest }> {
  const { units, shared } = splitPacks(bundle);
  const manifestUnits: ContentManifest['units'] = {};
  let order = 0;
  for (const unit of bundle.course.units) {
    const hash = await putPack(blob, stableStringify(units.get(unit.id)));
    manifestUnits[unit.id] = {
      hash,
      order: order++,
      lessons: Object.fromEntries(unit.lessons.map((l) => [l.id, lessonMinAppBuild(l)])),
      testOut: refsMinAppBuild(unit.testOut ?? [])
    };
  }
  const sharedHash = await putPack(blob, stableStringify(shared));

  for (let attempt = 0; ; attempt++) {
    try {
      const version = await db.transaction(async (tx) => {
        const [{ max }] = await tx.select({ max: sql<number>`coalesce(max(${contentReleases.version}), 0)::int` }).from(contentReleases);
        const v = max + 1;
        const manifest: ContentManifest = { version: v, publishedAt: opts.now.toISOString(), units: manifestUnits, shared: { hash: sharedHash } };
        await tx.insert(contentReleases).values({
          version: v,
          publishedAt: opts.now,
          publishedBy: opts.actorUserId,
          manifest,
          rolledBackFrom: opts.rolledBackFrom ?? null,
          snapshot: bundle,
          audioMap: opts.audioMap ?? {}
        });
        return v;
      });
      const manifest: ContentManifest = { version, publishedAt: opts.now.toISOString(), units: manifestUnits, shared: { hash: sharedHash } };
      applyToProcess(bundle, manifest);
      return { version, manifest };
    } catch (err) {
      if (attempt < 3 && /unique|duplicate/i.test(String((err as Error).message))) continue; // hai lần phát hành chạm nhau: thử lại
      throw err;
    }
  }
}

/** Nạp bản phát hành vào tiến trình Gateway (nguồn nội dung + bảng build tối thiểu). */
export function applyToProcess(bundle: ContentBundle, manifest: ContentManifest): void {
  setContentSource(bundle);
  const lessons: Record<string, number> = {};
  const testOut: Record<string, number> = {};
  for (const [unitId, u] of Object.entries(manifest.units)) {
    Object.assign(lessons, u.lessons);
    testOut[unitId] = u.testOut;
  }
  setLessonMinBuilds(lessons);
  setTestOutMinBuilds(testOut);
}

export async function publish(
  db: Db,
  blob: BlobStore,
  opts: { actorUserId: string | null; now: Date }
): Promise<PublishOutcome> {
  const state = await loadApproved(db);
  const errors: PublishError[] = state.orphanUnits.map((id) => ({ from: 'vi-a1', to: id, reason: 'orphan_unit' as const }));
  const all = await db.selectDistinct({ kind: contentEntries.kind, id: contentEntries.id }).from(contentEntries);
  const exists = new Set(all.map((r) => key(r.kind as ContentKind, r.id)));
  const prevRow = await latestRelease(db);
  const prev = (prevRow?.snapshot as ContentBundle | undefined) ?? null;

  const { bundle, excluded } = filterUnapproved(state.bundle, exists);
  // unit khai trong course nhưng chưa duyệt
  for (const id of state.missingUnits) excluded.push({ unitId: id, reason: 'unapproved_ref' });
  const wantOrder = state.bundle.course.units.map((u) => u.id);
  const courseRow = (await db.select().from(contentEntries).where(sql`${contentEntries.id} = 'vi-a1' and ${contentEntries.status} = 'approved'`))[0];
  const listedIds: string[] = (courseRow?.doc as { unitIds?: string[] } | undefined)?.unitIds ?? wantOrder;
  if (prev) restoreFromPrev(bundle, prev, listedIds, excluded);

  // kiểm cuối: schema, tham chiếu, dạng bài
  const parsed = ContentBundleSchema.safeParse(bundle);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 20)) errors.push({ from: String(issue.path[0] ?? ''), to: issue.path.join('.'), reason: 'schema' });
  }
  const have = new Set(bundleEntries(bundle).map((e) => key(e.kind, e.id)));
  for (const e of bundleEntries(bundle)) {
    for (const r of collectRefs(e.kind, e.doc)) {
      if (!have.has(key(r.kind, r.id)) && e.kind !== 'course') errors.push({ from: e.id, to: r.id, reason: 'broken_ref' });
    }
  }
  for (const unit of bundle.course.units) {
    for (const lesson of unit.lessons) {
      try {
        lessonMinAppBuild(lesson);
      } catch {
        errors.push({ from: lesson.id, to: lesson.id, reason: 'unknown_exercise_type' });
      }
    }
  }
  if (errors.length) return { ok: false, errors };
  const { version, manifest } = await writeRelease(db, blob, bundle, { actorUserId: opts.actorUserId, now: opts.now });
  return { ok: true, version, excluded: dedupeExcluded(excluded), manifest };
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
  opts: { actorUserId: string | null; now: Date }
): Promise<{ ok: true; version: number } | { ok: false; error: 'not_found' }> {
  const [row] = await db.select().from(contentReleases).where(eq(contentReleases.version, toVersion));
  if (!row) return { ok: false, error: 'not_found' };
  const { version } = await writeRelease(db, blob, row.snapshot as ContentBundle, {
    actorUserId: opts.actorUserId,
    now: opts.now,
    rolledBackFrom: toVersion,
    audioMap: row.audioMap
  });
  return { ok: true, version };
}

/** Bản phát hành mới nhất (hoặc undefined). */
export async function latestManifest(db: Db): Promise<ContentManifest | undefined> {
  return (await latestRelease(db))?.manifest as ContentManifest | undefined;
}

/** Lúc khởi động: nạp bản phát hành mới nhất vào tiến trình. Chưa có bản nào thì giữ bản mang sẵn. */
export async function loadLatestIntoProcess(db: Db): Promise<number | null> {
  const row = await latestRelease(db);
  if (!row) return null;
  applyToProcess(row.snapshot as ContentBundle, row.manifest as ContentManifest);
  return row.version;
}
