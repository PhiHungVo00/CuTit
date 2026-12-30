import { setContentSource, setLessonMinBuilds, setTestOutMinBuilds, type ContentBundle } from '@vietlearning/content';
import {
  DeprecatedLearnerIdsSchema, PublishedCultureCardsSchema, PublishedDialectEntriesSchema,
  PublishedExtraAppPagesSchema, PublishedHonorificPairsSchema, PublishedLegacyAppPagesSchema,
  PublishedPitchReferencesSchema, PublishedRoleplayScenariosSchema, PublishedToneSetsSchema, type ContentManifest,
} from '@vietlearning/contracts/course';
import { EventBus } from '@vietlearning/shared';

const FIELDS = ['words', 'sentences', 'letters', 'rimes', 'syllables', 'media', 'situations', 'stories', 'dialogues'] as const;
const EXTRA_SCHEMAS = {
  roleplayScenarios: PublishedRoleplayScenariosSchema,
  cultureCards: PublishedCultureCardsSchema,
  honorificPairs: PublishedHonorificPairsSchema,
  dialectEntries: PublishedDialectEntriesSchema,
  toneSets: PublishedToneSetsSchema,
  pitchReferences: PublishedPitchReferencesSchema,
};
type Pack = { unit?: ContentBundle['course']['units'][number]; items?: Partial<Record<(typeof FIELDS)[number], { id: string }[]>> } & Partial<Record<(typeof FIELDS)[number], { id: string }[]>>;

/** Ráp ContentBundle từ manifest + các gói. Unit theo thứ tự `order`; mục xếp theo mã (số học) cho ổn định. */
export function assembleBundle(manifest: ContentManifest, packs: ReadonlyMap<string, unknown>): ContentBundle {
  const get = (hash: string) => {
    const p = packs.get(hash) as Pack | undefined;
    if (!p) throw new Error(`thiếu gói ${hash}`);
    return p;
  };
  const out: Record<string, unknown[]> = Object.fromEntries(FIELDS.map((f) => [f, [] as unknown[]]));
  const units: unknown[] = [];
  for (const [, u] of Object.entries(manifest.units).sort((a, b) => a[1].order - b[1].order)) {
    const pack = get(u.hash);
    units.push(pack.unit);
    for (const f of FIELDS) out[f].push(...(pack.items?.[f] ?? []));
  }
  const shared = get(manifest.shared.hash);
  for (const f of FIELDS) out[f].push(...(shared[f] ?? []));
  for (const f of FIELDS) (out[f] as { id: string }[]).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const bundle = { course: { id: 'vi-a1', units }, ...out } as unknown as ContentBundle;
  const extras = shared as Record<string, unknown>;
  for (const [field, schema] of Object.entries(EXTRA_SCHEMAS)) {
    const result = schema.safeParse(extras[field]);
    if (result.success) Object.assign(bundle, { [field]: result.data });
  }
  const appPages: unknown[] = [];
  const seenPageIds = new Set<string>();
  for (const [field, schema] of [['appPages', PublishedLegacyAppPagesSchema], ['extraAppPages', PublishedExtraAppPagesSchema]] as const) {
    const result = schema.safeParse(extras[field]);
    if (!result.success) continue;
    for (const page of result.data) {
      if (seenPageIds.has(page.id)) continue;
      seenPageIds.add(page.id);
      appPages.push(page);
    }
  }
  if (appPages.length) Object.assign(bundle, { appPages });
  const deprecated = DeprecatedLearnerIdsSchema.safeParse(extras.deprecatedLearnerIds);
  if (deprecated.success) Object.assign(bundle, { deprecatedLearnerIds: deprecated.data });
  return bundle;
}

export interface MinBuilds {
  lessons: Record<string, number>;
  testOut: Record<string, number>;
}

export const minBuildsOf = (manifest: ContentManifest): MinBuilds => {
  const lessons: Record<string, number> = {};
  const testOut: Record<string, number> = {};
  for (const [unitId, u] of Object.entries(manifest.units)) {
    Object.assign(lessons, u.lessons);
    testOut[unitId] = u.testOut ?? 0;
  }
  return { lessons, testOut };
};

export interface ApplyDeps {
  isBusy(): boolean;
  /** Gọi `cb` khi trạng thái bận đổi; trả hàm hủy. */
  onBusyChange(cb: () => void): () => void;
}

let cancelPending: (() => void) | null = null;

/** Đổi nguồn ngay (không bận) hoặc chờ tới lúc hết bận (bài đang chạy giữ nguyên câu hỏi, đáp án, tiến độ). */
export function applyNow(bundle: ContentBundle, builds: MinBuilds): void {
  setContentSource(bundle);
  setLessonMinBuilds(builds.lessons);
  setTestOutMinBuilds(builds.testOut);
  EventBus.getInstance().emit('content:updated', undefined);
}

/** Bản mới đến khi đang chờ thì thay bản chờ cũ. Trả hàm hủy. */
export function applyWhenIdle(bundle: ContentBundle, builds: MinBuilds, deps: ApplyDeps): () => void {
  cancelPending?.();
  cancelPending = null;
  if (!deps.isBusy()) {
    applyNow(bundle, builds);
    return () => undefined;
  }
  let off: (() => void) | null = null;
  const cancel = () => {
    off?.();
    off = null;
    if (cancelPending === cancel) cancelPending = null;
  };
  off = deps.onBusyChange(() => {
    if (deps.isBusy()) return;
    cancel();
    applyNow(bundle, builds);
  });
  cancelPending = cancel;
  return cancel;
}
