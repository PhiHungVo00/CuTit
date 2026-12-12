import type { ContentManifest } from '@vietlearning/contracts/course';
import { createStore, type ContentStore } from './store';

export interface SyncDeps {
  baseUrl: string;
  fetch: typeof fetch;
  now(): number;
  caches: Pick<CacheStorage, 'open'>;
  store?: ContentStore;
}

export type SyncResult = 'unchanged' | 'downloaded' | 'failed';

const HEX64 = /^[a-f0-9]{64}$/;

/** Kiểm nhẹ (không dùng Zod): bản app cũ không được làm hỏng việc đồng bộ vì dạng bài lạ; băm đã bảo toàn dữ liệu. */
export function isManifest(x: unknown): x is ContentManifest {
  const m = x as ContentManifest | null;
  if (!m || typeof m !== 'object' || !Number.isInteger(m.version) || !m.units || typeof m.units !== 'object') return false;
  if (!m.shared || !HEX64.test(m.shared.hash)) return false;
  return Object.values(m.units).every((u) => u && HEX64.test(u.hash) && Number.isInteger(u.order) && u.lessons && typeof u.lessons === 'object');
}

export const manifestHashes = (m: ContentManifest): string[] => [...new Set([...Object.values(m.units).map((u) => u.hash), m.shared.hash])];

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Hỏi manifest, chỉ tải gói có băm chưa có, kiểm sha256, ghi manifest CUỐI CÙNG (đủ gói mới ghi), xóa gói mồ côi.
 * Mọi lỗi (offline, 5xx, sai băm) trả `'failed'`, giữ nguyên bản đang lưu, không ném, không hiện gì.
 */
export async function syncContent(deps: SyncDeps): Promise<SyncResult> {
  try {
    const store = deps.store ?? createStore(deps.caches);
    const stored = await store.readManifest();
    const res = await deps.fetch(`${deps.baseUrl}/v1/content/manifest`, {
      headers: stored ? { 'if-none-match': `"v${stored.version}"` } : {}
    });
    if (res.status === 304) return 'unchanged';
    if (!res.ok) return 'failed';
    const manifest: unknown = await res.json();
    if (!isManifest(manifest)) return 'failed';
    if (stored && stored.version >= manifest.version) return 'unchanged';

    let downloaded = false;
    for (const hash of manifestHashes(manifest)) {
      if (await store.hasPack(hash)) continue;
      const pack = await deps.fetch(`${deps.baseUrl}/v1/content/packs/${hash}.json`);
      if (!pack.ok) return 'failed';
      const bytes = await pack.arrayBuffer();
      if ((await sha256Hex(bytes)) !== hash) return 'failed';
      const body = new TextDecoder().decode(bytes);
      JSON.parse(body); // hỏng JSON thì ném, bắt ở dưới thành 'failed'
      await store.writePack(hash, body);
      downloaded = true;
    }
    await store.writeManifest(manifest);
    await store.prune(new Set(manifestHashes(manifest)));
    return downloaded ? 'downloaded' : 'unchanged';
  } catch {
    return 'failed';
  }
}
