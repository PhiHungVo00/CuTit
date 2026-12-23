/** Khóa Cache Storage của gói nội dung; tách riêng để main.tsx kiểm tra trước khi nạp chunk boot. */
export const CONTENT_CACHE = 'becutit-content-v1';
export const ORIGIN = 'https://content.becutit.invalid';
export const MANIFEST_KEY = `${ORIGIN}/manifest.json`;

/** Chỉ nạp chunk khôi phục nội dung khi máy đã lưu một manifest (người dùng mới thì không tải chunk boot). */
export async function hasStoredContent(caches: Pick<CacheStorage, 'match'> | undefined = globalThis.caches): Promise<boolean> {
  return Boolean(await caches?.match(MANIFEST_KEY, { cacheName: CONTENT_CACHE }));
}

/** Kiểm tra manifest rồi mới nạp chunk boot + khôi phục nội dung đã tải (main.tsx chờ tối đa 800 ms). */
export async function bootIfStored(): Promise<void> {
  if (await hasStoredContent()) await (await import('./boot')).bootContent();
}
