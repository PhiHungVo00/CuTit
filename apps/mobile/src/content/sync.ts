import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';
import { assembleRelease, packHashes, parseManifest, type Release } from './release';

interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

interface SyncDeps {
  baseUrl: string;
  storage: Storage;
  fetch(url: string, init: RequestInit): Promise<Response>;
  bundledVersion: number;
  onRelease(release: Release | null): void;
}

const matchesHash = (bytes: Uint8Array, hash: string) => bytesToHex(sha256(bytes)) === hash;

/** Một manifest cho mỗi Gateway. Chỉ đổi con trỏ sau khi tất cả gói đã được kiểm và ghi xong. */
export function createContentSync({ baseUrl, storage, fetch, bundledVersion, onRelease }: SyncDeps) {
  const prefix = 'cutit_rn_content_v1:' + baseUrl + ':';
  const manifestKey = prefix + 'manifest';
  const packKey = (hash: string) => prefix + hash;
  let current: Release | null = null;
  let restored = false;
  let inflight: Promise<void> | undefined;

  async function readPack(hash: string) {
    const body = await storage.getItem(packKey(hash));
    return body !== null && matchesHash(Buffer.from(body, 'utf8'), hash) ? body : null;
  }

  async function restore() {
    try {
      const raw = await storage.getItem(manifestKey);
      if (!raw) return;
      const manifest = parseManifest(JSON.parse(raw));
      if (manifest.version <= bundledVersion) return;
      const packs = new Map<string, string>();
      for (const hash of packHashes(manifest)) {
        const body = await readPack(hash);
        if (body === null) return;
        packs.set(hash, body);
      }
      current = assembleRelease(manifest, packs);
      onRelease(current);
    } catch {
      // Bản đóng gói sẵn sàng nếu cache thiếu hoặc hỏng.
    }
  }

  async function get<T>(path: string, init: RequestInit, read: (response: Response) => Promise<T>) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      return await read(await fetch(baseUrl + path, { ...init, signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function update() {
    if (!restored) {
      await restore();
      restored = true;
    }
    const previous = current?.manifest;
    const headers: HeadersInit = previous ? { 'if-none-match': `"v${previous.version}"` } : {};
    const response = await get('/v1/content/manifest', { headers }, async res => ({
      withdrawn: res.status === 404 && (await res.json())?.error === 'no_release',
      manifest: res.ok ? parseManifest(await res.json()) : undefined,
    }));
    if (response.withdrawn) {
      await storage.removeItem(manifestKey);
      current = null;
      onRelease(null);
      if (previous) await Promise.allSettled(packHashes(previous).map(hash => storage.removeItem(packKey(hash))));
      return;
    }
    const manifest = response.manifest;
    if (!manifest || manifest.version <= (previous?.version ?? bundledVersion)) return;

    const packs = new Map<string, string>();
    const downloaded = new Map<string, string>();
    for (const hash of packHashes(manifest)) {
      const cached = await readPack(hash);
      if (cached !== null) {
        packs.set(hash, cached);
        continue;
      }
      const body = await get(`/v1/content/packs/${hash}.json`, {}, async res => {
        if (!res.ok) throw new Error('Content pack unavailable');
        const bytes = Buffer.from(await res.arrayBuffer());
        if (!matchesHash(bytes, hash)) throw new Error('Invalid content hash');
        const body = bytes.toString('utf8');
        if (!bytes.equals(Buffer.from(body, 'utf8'))) throw new Error('Invalid pack encoding');
        return body;
      });
      packs.set(hash, body);
      downloaded.set(hash, body);
    }

    const release = assembleRelease(manifest, packs);
    for (const [hash, body] of downloaded) await storage.setItem(packKey(hash), body);
    await storage.setItem(manifestKey, JSON.stringify(manifest));
    current = release;
    onRelease(release);
    if (previous) {
      await Promise.allSettled(packHashes(previous).filter(hash => !packs.has(hash))
        .map(hash => storage.removeItem(packKey(hash))));
    }
  }

  return () => inflight ??= update().catch(() => {
    // Offline, dữ liệu sai hoặc lỗi lưu trữ: giữ nguồn hợp lệ đang dùng.
  }).finally(() => { inflight = undefined; });
}
