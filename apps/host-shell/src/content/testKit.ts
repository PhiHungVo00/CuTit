// Chỉ dùng trong test: Cache Storage giả trong bộ nhớ + dựng manifest/gói giống Gateway.
import { createHash } from 'node:crypto';

export function fakeCaches() {
  const stores = new Map<string, Map<string, string>>();
  return {
    stores,
    async open(name: string) {
      const m = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
      return {
        async match(key: string) {
          const body = m.get(key);
          return body === undefined ? undefined : new Response(body);
        },
        async put(key: string, res: Response) {
          m.set(key, await res.text());
        },
        async delete(req: Request | string) {
          return m.delete(typeof req === 'string' ? req : req.url);
        },
        async keys() {
          return [...m.keys()].map((url) => new Request(url));
        }
      };
    }
  } as unknown as Pick<CacheStorage, 'open'> & { stores: Map<string, Map<string, string>> };
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export interface Fixture {
  manifest: any;
  packs: Map<string, string>;
}

/** `units`: id → { lessons: id → build }. Mỗi unit một gói chứa một từ `w<id>`; gói dùng chung có một từ `ws`. */
export function makeFixture(version: number, units: Record<string, { word: string; lessons?: Record<string, number> }>): Fixture {
  const packs = new Map<string, string>();
  const manifest: any = { version, publishedAt: '2026-12-09T00:00:00.000Z', units: {}, shared: { hash: '' } };
  Object.entries(units).forEach(([id, u], order) => {
    const unit = { id, level: 'A1', title: id, titleEn: id, icon: 'x', reviewed: true, lessons: Object.keys(u.lessons ?? { [`${id}l1`]: 0 }).map((l) => ({ id: l, title: l, titleEn: l, exercises: [] })), testOut: [] };
    const body = JSON.stringify({ unit, items: { words: [{ id: u.word, vi: u.word, en: u.word, reviewed: true }] } });
    const hash = sha(body);
    packs.set(hash, body);
    manifest.units[id] = { hash, order, lessons: u.lessons ?? { [`${id}l1`]: 0 }, testOut: 0 };
  });
  const shared = JSON.stringify({ words: [{ id: 'ws', vi: 'ws', en: 'ws', reviewed: true }] });
  manifest.shared.hash = sha(shared);
  packs.set(manifest.shared.hash, shared);
  return { manifest, packs };
}

/** fetch giả theo Gateway: manifest (ETag, 304) và gói theo băm. `calls` ghi các URL đã gọi. */
export function fakeGateway(getFixture: () => Fixture | null, opts: { corrupt?: boolean } = {}) {
  const calls: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(url);
    const fx = getFixture();
    if (!fx) throw new TypeError('offline');
    if (url.endsWith('/v1/content/manifest')) {
      const etag = `"v${fx.manifest.version}"`;
      if ((init?.headers as Record<string, string> | undefined)?.['if-none-match'] === etag) return new Response(null, { status: 304 });
      return new Response(JSON.stringify(fx.manifest), { status: 200, headers: { etag } });
    }
    const m = /\/packs\/([a-f0-9]{64})\.json$/.exec(url);
    const body = m && fx.packs.get(m[1]);
    if (!body) return new Response('nope', { status: 404 });
    return new Response(opts.corrupt ? `${body} ` : body, { status: 200 });
  }) as unknown as typeof fetch;
  return { fetch: f, calls };
}
