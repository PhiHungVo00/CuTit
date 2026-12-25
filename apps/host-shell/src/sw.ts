export {};

interface ManifestEntry {
  url: string;
  revision: string | null;
}

interface PrecacheEntry {
  /** URL tuyệt đối dùng làm khóa lưu trong CACHE (kèm `?__rev=` nếu có revision). */
  cacheKey: string;
  /** URL gốc dùng khi tải qua mạng (`index.html` luôn đổi sang `/`). */
  fetchUrl: string;
  revision: string | null;
  isHtml: boolean;
}

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response> | Response): void;
}

interface SwMessageEvent extends Event {
  readonly data: unknown;
}

interface SwGlobalScope {
  readonly location: Location;
  readonly registration: ServiceWorkerRegistration;
  readonly caches: CacheStorage;
  readonly __WB_MANIFEST: ReadonlyArray<ManifestEntry | string>;
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}

// Khai báo cục bộ trong module để không xung đột với lib DOM của tsconfig.
declare const self: SwGlobalScope;

// Tên cache không chứa "-precache-" để SW Workbox cũ không bao giờ xóa nhầm.
const CACHE = 'becutit-shell-v1';
const LEGACY_CACHE_PREFIX = 'workbox-precache';
const NAV_DENYLIST = [/^\/v1\//, /^\/healthz/, /^\/google-callback/];
const INSTALL_CONCURRENCY = 6;
const INDEX_URL = `${self.location.origin}/index.html`;
const ROOT_URL = `${self.location.origin}/`;

function buildManifest(raw: ReadonlyArray<ManifestEntry | string>): Map<string, PrecacheEntry> {
  const map = new Map<string, PrecacheEntry>();
  for (const item of raw) {
    const rawUrl = typeof item === 'string' ? item : item.url;
    const revision = typeof item === 'string' ? null : item.revision;
    const parsed = new URL(rawUrl, self.location.origin);
    const matchUrl = parsed.href;
    if (map.has(matchUrl)) continue;

    const keyUrl = new URL(matchUrl);
    if (revision !== null && revision !== undefined) {
      keyUrl.searchParams.set('__rev', revision);
    }
    const isHtml = parsed.pathname === '/' || parsed.pathname.toLowerCase().endsWith('.html');
    // Cloudflare Pages trả 308 cho /index.html -> /, nên luôn tải qua /.
    const fetchUrl = parsed.pathname === '/index.html' ? ROOT_URL : matchUrl;

    map.set(matchUrl, {
      cacheKey: keyUrl.href,
      fetchUrl,
      revision: revision ?? null,
      isHtml
    });
  }
  return map;
}

const ENTRIES_BY_URL = buildManifest(self.__WB_MANIFEST);
const ENTRIES = [...ENTRIES_BY_URL.values()];
const CURRENT_KEYS = new Set(ENTRIES.map((entry) => entry.cacheKey));
const INDEX_ENTRY = ENTRIES_BY_URL.get(INDEX_URL) ?? ENTRIES_BY_URL.get(ROOT_URL);

function cleanResponse(res: Response): Response {
  if (!res.redirected) return res;
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers
  });
}

function isValidResponse(res: Response, entry: PrecacheEntry): boolean {
  if (!res.ok) return false;
  if (entry.isHtml) return true;
  // Pages trả index.html kèm 200 cho chunk cũ đã bị xóa — không bao giờ lưu vào cache.
  const contentType = res.headers.get('content-type') ?? '';
  return !contentType.toLowerCase().includes('text/html');
}

async function fetchEntry(entry: PrecacheEntry): Promise<Response> {
  const init: RequestInit | undefined = entry.revision !== null ? { cache: 'reload' } : undefined;
  return cleanResponse(await fetch(entry.fetchUrl, init));
}

async function cacheMissingEntries(failOnError: boolean): Promise<void> {
  const cache = await self.caches.open(CACHE);
  const existing = new Set((await cache.keys()).map((req) => req.url));
  const missing = ENTRIES.filter((entry) => !existing.has(entry.cacheKey));
  if (missing.length === 0) return;

  let next = 0;
  let failed = false;
  const workerCount = Math.min(INSTALL_CONCURRENCY, missing.length);

  async function worker(): Promise<void> {
    while (next < missing.length) {
      if (failOnError && failed) return;
      const entry = missing[next++];
      try {
        const res = await fetchEntry(entry);
        if (!isValidResponse(res, entry)) {
          throw new Error(`Phản hồi không hợp lệ cho ${entry.fetchUrl} (${res.status})`);
        }
        await cache.put(entry.cacheKey, res);
      } catch (err) {
        if (failOnError) {
          failed = true;
          throw err;
        }
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

async function cacheHasIndex(name: string): Promise<boolean> {
  const cache = await self.caches.open(name);
  const keys = await cache.keys();
  return keys.some((req) => new URL(req.url).pathname === '/index.html');
}

async function hasBrokenPredecessor(): Promise<boolean> {
  if (!self.registration.active) return false;
  const names = await self.caches.keys();
  const legacyNames = names.filter((name) => name.includes(LEGACY_CACHE_PREFIX));
  if (legacyNames.length > 0) {
    for (const name of legacyNames) {
      if (!(await cacheHasIndex(name))) return true;
    }
    return false;
  }
  if (!names.includes(CACHE)) return true;
  return !(await cacheHasIndex(CACHE));
}

async function pruneOldEntries(): Promise<void> {
  const cache = await self.caches.open(CACHE);
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter((req) => !CURRENT_KEYS.has(req.url))
      .map((req) => cache.delete(req))
  );
  const names = await self.caches.keys();
  await Promise.all(
    names
      .filter((name) => name.includes(LEGACY_CACHE_PREFIX))
      .map((name) => self.caches.delete(name))
  );
}

function stripTrackingParams(url: URL): string {
  const clean = new URL(url.href);
  for (const key of [...clean.searchParams.keys()]) {
    if (key === 'fbclid' || key.startsWith('utm_')) {
      clean.searchParams.delete(key);
    }
  }
  return clean.href;
}

function findEntry(url: URL, isNavigate: boolean): PrecacheEntry | undefined {
  const cleanUrl = stripTrackingParams(url);
  if (cleanUrl === ROOT_URL) return INDEX_ENTRY;
  const matched = ENTRIES_BY_URL.get(cleanUrl);
  if (matched) return matched;
  return isNavigate ? INDEX_ENTRY : undefined;
}

async function respondFromCacheOrNetwork(
  entry: PrecacheEntry,
  isNavigate: boolean,
  event: SwFetchEvent
): Promise<Response> {
  const cache = await self.caches.open(CACHE);
  const cached = await cache.match(entry.cacheKey, { ignoreVary: true });
  if (cached) return cached;

  const response = await fetchEntry(entry);
  const putPromise = isValidResponse(response, entry)
    ? cache.put(entry.cacheKey, response.clone()).catch(() => undefined)
    : Promise.resolve();
  if (isNavigate) {
    event.waitUntil(putPromise.then(() => cacheMissingEntries(false)).catch(() => undefined));
  } else {
    event.waitUntil(putPromise);
  }
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const broken = await hasBrokenPredecessor();
      await cacheMissingEntries(true);
      // Chỉ tự skipWaiting khi bản đang hoạt động đã mất /index.html; bình thường giữ prompt.
      if (broken) await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Không dọn cache khi đã có SW mới đang cài hoặc chờ, tránh xóa nhầm entry của bản mới.
      if (!self.registration.installing && !self.registration.waiting) {
        await pruneOldEntries().catch(() => undefined);
      }
      await cacheMissingEntries(false).catch(() => undefined);
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data as { type?: unknown } | null;
  if (data && data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNavigate = req.mode === 'navigate';
  if (isNavigate) {
    const pathAndSearch = url.pathname + url.search;
    if (NAV_DENYLIST.some((pattern) => pattern.test(pathAndSearch))) return;
  }

  const entry = findEntry(url, isNavigate);
  if (!entry) return;

  event.respondWith(respondFromCacheOrNetwork(entry, isNavigate, event));
});
