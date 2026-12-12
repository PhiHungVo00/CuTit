import type { ContentManifest } from '@vietlearning/contracts/course';

/** Cache Storage của gói nội dung: `manifest.json` + `packs/<hash>.json` (khóa là URL giả, không bao giờ qua mạng). */
export const CONTENT_CACHE = 'becutit-content-v1';
const ORIGIN = 'https://content.becutit.invalid';
const MANIFEST_KEY = `${ORIGIN}/manifest.json`;
const packKey = (hash: string) => `${ORIGIN}/packs/${hash}.json`;
const PACK_RE = /\/packs\/([a-f0-9]{64})\.json$/;

export interface ContentStore {
  readManifest(): Promise<ContentManifest | null>;
  writeManifest(manifest: ContentManifest): Promise<void>;
  hasPack(hash: string): Promise<boolean>;
  readPack(hash: string): Promise<unknown | null>;
  writePack(hash: string, body: string): Promise<void>;
  /** Xóa mọi gói không nằm trong `keep`. */
  prune(keep: ReadonlySet<string>): Promise<void>;
}

const json = (body: string) => new Response(body, { headers: { 'content-type': 'application/json' } });

export function createStore(caches: Pick<CacheStorage, 'open'>): ContentStore {
  const open = () => caches.open(CONTENT_CACHE);
  return {
    async readManifest() {
      const hit = await (await open()).match(MANIFEST_KEY);
      if (!hit) return null;
      try {
        return (await hit.json()) as ContentManifest;
      } catch {
        return null;
      }
    },
    async writeManifest(manifest) {
      await (await open()).put(MANIFEST_KEY, json(JSON.stringify(manifest)));
    },
    async hasPack(hash) {
      return Boolean(await (await open()).match(packKey(hash)));
    },
    async readPack(hash) {
      const hit = await (await open()).match(packKey(hash));
      if (!hit) return null;
      try {
        return await hit.json();
      } catch {
        return null;
      }
    },
    async writePack(hash, body) {
      await (await open()).put(packKey(hash), json(body));
    },
    async prune(keep) {
      const cache = await open();
      for (const req of await cache.keys()) {
        const m = PACK_RE.exec(req.url);
        if (m && !keep.has(m[1])) await cache.delete(req);
      }
    }
  };
}
