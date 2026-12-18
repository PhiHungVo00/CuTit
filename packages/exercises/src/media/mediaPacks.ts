import { readPack, openPackCache, packCacheName } from '../packStorage';

export const MEDIA_CACHE = packCacheName('media');

/** Nguồn ảnh tạm cho xem trước. URL do caller lấy từ tài liệu đã kiểm schema. */
export function registerPreviewMedia(id: string, items: ReadonlyMap<string, string>): () => void {
  packs.set(id, new Map(items));
  for (const listener of listeners) listener();
  return () => {
    packs.delete(id);
    for (const listener of listeners) listener();
  };
}

const FILE_NAME = /^[0-9a-f]{64}\.(svg|webp)$/;
const packs = new Map<string, Map<string, string>>();
const listeners = new Set<() => void>();

export function subscribeMediaPacks(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const openMediaCache = () => openPackCache('media');

/** Nạp gói tranh trước khi vào bài, lưu bản có thể dùng lại khi mất mạng. */
export async function prefetchMediaPack(unitId: string): Promise<number> {
  try {
    const manifest = await readPack('media', encodeURIComponent(unitId));
    if (!manifest) return 0;
    const { copy, cache, base, url, files } = manifest;
    const pack = new Map<string, string>();
    for (const [id, file] of files) {
      if (typeof file === 'string' && FILE_NAME.test(file)) pack.set(id, `${base}/${file}`);
    }
    packs.set(unitId, pack);
    for (const listener of listeners) listener();
    if (!cache || !copy) return 0;
    await cache.put(url, copy).catch(() => undefined);

    let ready = 0;
    for (const fileUrl of new Set(pack.values())) {
      try {
        if (!(await cache.match(fileUrl))) await cache.add(fileUrl);
        ready++;
      } catch {
        // Tranh thiếu không cản người học tiếp tục bài.
      }
    }
    return ready;
  } catch {
    return 0;
  }
}

/** URL tệp từ manifest của một gói đã nạp. */
export function mediaUrl(mediaId: string): string | undefined {
  for (const pack of packs.values()) {
    const url = pack.get(mediaId);
    if (url) return url;
  }
  return undefined;
}
