import type { ContentBundle } from '@vietlearning/content';
import type { MinBuilds } from './apply';
import { createStore, type ContentStore } from './store';
import { manifestHashes } from './sync';

export interface Stored {
  bundle: ContentBundle;
  builds: MinBuilds;
  version: number;
}

/** Đọc bản đã tải từ cache. Thiếu manifest hay thiếu gói nào thì `null` (dùng bản mang sẵn). */
export async function loadStored(caches: Pick<CacheStorage, 'open'>, store: ContentStore = createStore(caches)): Promise<Stored | null> {
  try {
    const manifest = await store.readManifest();
    if (!manifest) return null;
    const { assembleBundle, minBuildsOf } = await import('./apply'); // gói nội dung chỉ nạp khi thật sự có bản đã tải
    const packs = new Map<string, unknown>();
    for (const hash of manifestHashes(manifest)) {
      const pack = await store.readPack(hash);
      if (!pack) return null;
      packs.set(hash, pack);
    }
    return { bundle: assembleBundle(manifest, packs), builds: minBuildsOf(manifest), version: manifest.version };
  } catch {
    return null;
  }
}

/** Lúc khởi động (trước khi vẽ màn học): nạp bản đã tải. `main.tsx` chỉ chờ tối đa 800 ms. */
export async function bootContent(caches: Pick<CacheStorage, 'open'> | undefined = globalThis.caches): Promise<boolean> {
  if (!caches) return false;
  const stored = await loadStored(caches);
  if (!stored) return false;
  (await import('./apply')).applyNow(stored.bundle, stored.builds);
  return true;
}
