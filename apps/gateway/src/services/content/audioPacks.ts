import { desc, eq } from 'drizzle-orm';
import { getContentSource, isIntroUnit, packDialect, setContentSource, speakableTexts, type ContentBundle } from '@vietlearning/content';
import { AudioPackSchema, DialectSchema, type AudioPack } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import type { Tx } from '../admin/audit.js';
import { PACK_FILE_RE } from '../tts/audioStore.js';

export type AudioMap = Record<string, AudioPack['items']>;

export async function buildAudioMap(tx: Tx, bundle: ContentBundle): Promise<AudioMap> {
  const t = schema.contentAudio;
  const rows = await tx.select({ text: t.text, dialect: t.dialect, key: t.sha256 }).from(t).where(eq(t.status, 'approved'));
  if (!rows.length) return {};

  const approved = new Map(rows.map(({ text, dialect, key }) => [JSON.stringify([dialect, text]), key]));
  const previous = getContentSource();
  // These lookups are synchronous. Restore the live source before yielding to another request.
  setContentSource(bundle);
  try {
    const map: AudioMap = {};
    for (const unit of bundle.course.units) {
      for (const dialect of DialectSchema.options) {
        if (packDialect(unit, dialect) !== dialect) continue;
        const entries = speakableTexts(unit.id, dialect).flatMap((text) => {
          const key = approved.get(JSON.stringify([dialect, text]))
            ?? (isIntroUnit(unit) && dialect !== 'north' ? approved.get(JSON.stringify(['north', text])) : undefined);
          return key ? [[text, key] as const] : [];
        });
        if (entries.length) map[`${unit.id}-${dialect}`] = Object.fromEntries(entries);
      }
    }
    return map;
  } finally {
    setContentSource(previous);
  }
}

export async function releaseAssetSource(db: Db, version?: number) {
  const t = schema.contentReleases;
  const [row] = await db.select({ snapshot: t.snapshot, audioMap: t.audioMap }).from(t)
    .where(version === undefined ? undefined : eq(t.version, version)).orderBy(desc(t.version)).limit(1);
  return row;
}

const MAX_CACHED_VERSIONS = 4;

/** Bộ nhớ theo `db` và số bản phát hành bất biến; luôn kiểm số bản trước, dùng chung promise đang chạy và bỏ khi lỗi. */
export function createReleaseVersionCache<T>(
  load: (db: Db, version: number) => Promise<T | undefined>,
  maxVersions = MAX_CACHED_VERSIONS
): (db: Db, version?: number) => Promise<T | undefined> {
  const byDb = new WeakMap<Db, Map<number, Promise<T | undefined>>>();
  return async (db, version) => {
    const t = schema.contentReleases;
    const [row] = await db.select({ version: t.version }).from(t)
      .where(version === undefined ? undefined : eq(t.version, version))
      .orderBy(desc(t.version))
      .limit(1);
    if (!row) return undefined;
    const target = row.version;
    const existing = byDb.get(db);
    const cache = existing ?? new Map<number, Promise<T | undefined>>();
    if (!existing) byDb.set(db, cache);
    const hit = cache.get(target);
    if (hit) {
      cache.delete(target);
      cache.set(target, hit);
      return hit;
    }
    const pending: Promise<T | undefined> = load(db, target).then(
      (value) => {
        if (value === undefined && cache.get(target) === pending) cache.delete(target);
        return value;
      },
      (err) => {
        if (cache.get(target) === pending) cache.delete(target);
        throw err;
      }
    );
    cache.set(target, pending);
    if (cache.size > maxVersions) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return pending;
  };
}

const cachedAudioMap = createReleaseVersionCache(async (db, version) => {
  const t = schema.contentReleases;
  const [row] = await db.select({ audioMap: t.audioMap }).from(t).where(eq(t.version, version)).limit(1);
  return row?.audioMap as AudioMap | undefined;
});

/** undefined = dùng gói mang sẵn; null khi phiên bản được yêu cầu không có gói. */
export async function releasedAudioPack(db: Db, name: string, version?: number): Promise<AudioPack | null | undefined> {
  if (!PACK_FILE_RE.test(name + '.json')) return null;
  const map = await cachedAudioMap(db, version);
  if (!map) return version === undefined ? undefined : null;
  // Không kèm số bản mà bản mới nhất thiếu gói => dùng gói mang sẵn như trước.
  if (!Object.hasOwn(map, name)) return version === undefined ? undefined : null;
  const split = name.lastIndexOf('-');
  return AudioPackSchema.parse({
    version: 1, pack: name.slice(0, split), dialect: name.slice(split + 1),
    model: 'content', voice: 'reviewed', items: map[name],
  });
}
