import { AudioPackSchema } from '@vietlearning/contracts/api';
import { asc, eq, gt } from 'drizzle-orm';
import { schema, type Db } from '../../db/client.js';
import type { FileAudioStore } from '../tts/audioStore.js';
import { readCachedBundledPacks } from './mediaFiles.js';
const { contentAudio, contentReleases } = schema;

interface ReleaseAssetsCache {
  lastVersion: number;
  audioKeys: Set<string>;
  mediaFiles: Set<string>;
}

const releaseCache = new WeakMap<Db, ReleaseAssetsCache>();
const audioPackKeysCache = new WeakMap<readonly unknown[], Set<string>>();
const mediaPackFilesCache = new WeakMap<readonly unknown[], Set<string>>();

function collectAudioKeys(target: Set<string>, audioMap: unknown): void {
  if (!audioMap || typeof audioMap !== 'object') return;
  for (const pack of Object.values(audioMap)) {
    if (!pack || typeof pack !== 'object') continue;
    for (const value of Object.values(pack)) {
      if (typeof value === 'string') target.add(value);
    }
  }
}

function collectMediaFiles(target: Set<string>, snapshot: unknown): void {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return;
  const media = (snapshot as { media?: unknown }).media;
  if (!Array.isArray(media)) return;
  for (const item of media) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const file = (item as { file?: unknown }).file;
      if (typeof file === 'string') target.add(file);
    }
  }
}

/** Bản phát hành bất biến: mỗi request chỉ đọc các bản mới hơn `lastVersion`. */
async function getReleaseAssets(db: Db): Promise<ReleaseAssetsCache> {
  let cache = releaseCache.get(db);
  if (!cache) {
    cache = { lastVersion: 0, audioKeys: new Set(), mediaFiles: new Set() };
    releaseCache.set(db, cache);
  }
  const rows = await db
    .select({
      version: contentReleases.version,
      audioMap: contentReleases.audioMap,
      snapshot: contentReleases.snapshot,
    })
    .from(contentReleases)
    .where(gt(contentReleases.version, cache.lastVersion))
    .orderBy(asc(contentReleases.version));
  for (const row of rows) {
    collectAudioKeys(cache.audioKeys, row.audioMap);
    collectMediaFiles(cache.mediaFiles, row.snapshot);
    if (row.version > cache.lastVersion) cache.lastVersion = row.version;
  }
  return cache;
}

async function getBundledAudioKeys(dir: string): Promise<Set<string>> {
  const packs = await readCachedBundledPacks(dir);
  let keys = audioPackKeysCache.get(packs);
  if (!keys) {
    keys = new Set();
    for (const data of packs) {
      const pack = AudioPackSchema.safeParse(data);
      if (pack.success) {
        for (const value of Object.values(pack.data.items)) keys.add(value);
      }
    }
    audioPackKeysCache.set(packs, keys);
  }
  return keys;
}

async function getBundledMediaFiles(dir: string): Promise<Set<string>> {
  const packs = await readCachedBundledPacks(dir);
  let files = mediaPackFilesCache.get(packs);
  if (!files) {
    files = new Set();
    for (const pack of packs) {
      if (!pack || typeof pack !== 'object' || !('items' in pack)) continue;
      const { items } = pack;
      if (!items || typeof items !== 'object') continue;
      for (const value of Object.values(items)) {
        if (typeof value === 'string') files.add(value);
      }
    }
    mediaPackFilesCache.set(packs, files);
  }
  return files;
}

/**
 * Mức cho phép phục vụ `/audio/<sha256>.wav`:
 * - `'any'`: có dòng `approved`/`superseded`, hoặc nằm trong `audioMap` bản phát hành / gói mang sẵn (được đọc cả blob và kho TTS).
 * - `'store'`: không có dòng quản trị và không nằm trong bản phát hành / gói mang sẵn (chỉ đọc kho TTS, không đọc blob).
 * - `false`: có dòng quản trị nhưng tất cả đều chưa duyệt và không thuộc bản phát hành / gói mang sẵn.
 */
export async function publicAudioAllowed(db: Db, store: FileAudioStore, key: string): Promise<'any' | 'store' | false> {
  const rows = await db.select({ status: contentAudio.status }).from(contentAudio)
    .where(eq(contentAudio.sha256, key));
  if (rows.some(({ status }) => status === 'approved' || status === 'superseded')) return 'any';

  if ((await getReleaseAssets(db)).audioKeys.has(key)) return 'any';
  if ((await getBundledAudioKeys(store.dir)).has(key)) return 'any';
  return rows.length ? false : 'store';
}

/** Máy học có thể còn giữ gói của bất kỳ bản phát hành nào. */
export async function publicMediaAllowed(db: Db, mediaDir: string, file: string): Promise<boolean> {
  if ((await getReleaseAssets(db)).mediaFiles.has(file)) return true;
  return (await getBundledMediaFiles(mediaDir)).has(file);
}
