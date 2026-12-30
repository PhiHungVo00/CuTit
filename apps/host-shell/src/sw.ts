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

interface SwLockManager {
  request<T>(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
    callback: (lock: object | null) => Promise<T> | T
  ): Promise<T>;
}

interface SwGlobalScope {
  readonly location: Location;
  readonly registration: ServiceWorkerRegistration;
  readonly caches: CacheStorage;
  readonly navigator?: { readonly locks?: SwLockManager };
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
const META_CACHE = 'becutit-meta';
const LEGACY_CACHE_PREFIX = 'workbox-precache';
const SHELL_LOCK = 'becutit-shell';
const NAV_DENYLIST = [/^\/v1\//, /^\/healthz/, /^\/google-callback/];
const INSTALL_CONCURRENCY = 6;
const APP_SCRIPT_RE = /\/assets\/app-[A-Za-z0-9_-]+\.js(?=["'\s>?#]|$)/g;
const INDEX_URL = `${self.location.origin}/index.html`;
const ROOT_URL = `${self.location.origin}/`;
const ACTIVE_INDEX_MARKER_URL = `${self.location.origin}/__active_index`;

let repairedOnFirstNav = false;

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

async function isValidResponse(res: Response, entry: PrecacheEntry): Promise<boolean> {
  if (!res.ok) return false;
  if (!entry.isHtml) {
    // Pages trả index.html kèm 200 cho chunk cũ đã bị xóa — không bao giờ lưu vào cache.
    const contentType = res.headers.get('content-type') ?? '';
    return !contentType.toLowerCase().includes('text/html');
  }
  if (entry !== INDEX_ENTRY) return true;
  // Chỉ lưu index.html khi mọi script entry /assets/app-<hash>.js đều thuộc manifest bản này.
  const html = await res.clone().text();
  const scripts = html.match(APP_SCRIPT_RE);
  if (!scripts || scripts.length === 0) return false;
  return scripts.every((path) => ENTRIES_BY_URL.has(`${self.location.origin}${path}`));
}

async function fetchEntry(entry: PrecacheEntry, forceReload = false): Promise<Response> {
  const init: RequestInit | undefined =
    forceReload || entry.revision !== null ? { cache: 'reload' } : undefined;
  return cleanResponse(await fetch(entry.fetchUrl, init));
}

async function fetchCheckedEntry(entry: PrecacheEntry): Promise<{ response: Response; valid: boolean }> {
  const first = await fetchEntry(entry, false);
  if (await isValidResponse(first, entry)) return { response: first, valid: true };
  // Đã dùng cache: 'reload' ở lần đầu thì không cần tải lại lần hai.
  if (entry.revision !== null) return { response: first, valid: false };
  // Tài nguyên có hash có thể bị kẹt bản fallback HTML trong HTTP cache.
  const retry = await fetchEntry(entry, true);
  return { response: retry, valid: await isValidResponse(retry, entry) };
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
        const { response, valid } = await fetchCheckedEntry(entry);
        if (!valid) {
          if (failOnError) {
            throw new Error(`Phản hồi không hợp lệ cho ${entry.fetchUrl} (${response.status})`);
          }
          continue;
        }
        await cache.put(entry.cacheKey, response);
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

async function readActiveMarker(): Promise<string | null> {
  const names = await self.caches.keys();
  if (!names.includes(META_CACHE)) return null;
  const meta = await self.caches.open(META_CACHE);
  const res = await meta.match(ACTIVE_INDEX_MARKER_URL);
  if (!res) return null;
  const key = (await res.text()).trim();
  return key || null;
}

async function writeActiveMarker(): Promise<void> {
  if (!INDEX_ENTRY) return;
  const meta = await self.caches.open(META_CACHE);
  await meta.put(
    ACTIVE_INDEX_MARKER_URL,
    new Response(INDEX_ENTRY.cacheKey, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  );
}

async function hasBrokenPredecessor(): Promise<boolean> {
  if (!self.registration.active) return false;
  const marker = await readActiveMarker();
  if (marker !== null) {
    const cache = await self.caches.open(CACHE);
    return !(await cache.match(marker, { ignoreVary: true }));
  }
  // Không có dấu hiệu: bản đang chạy là Workbox cũ hoặc kho cache đã bị xóa sạch.
  const names = await self.caches.keys();
  for (const name of names) {
    if (name.includes(LEGACY_CACHE_PREFIX) && (await cacheHasIndex(name))) {
      return false;
    }
  }
  return true;
}

async function withSharedShellLock<T>(work: () => Promise<T>): Promise<T> {
  const locks = self.navigator?.locks;
  if (!locks) return work();
  return locks.request(SHELL_LOCK, { mode: 'shared' }, () => work());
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

async function pruneIfIdle(): Promise<void> {
  const run = async () => {
    // Không dọn cache khi đã có SW mới đang cài hoặc chờ, tránh xóa nhầm entry của bản mới.
    if (!self.registration.installing && !self.registration.waiting) {
      await pruneOldEntries();
    }
  };
  const locks = self.navigator?.locks;
  if (!locks) {
    await run();
    return;
  }
  await locks.request(SHELL_LOCK, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
    if (!lock) return;
    await run();
  });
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

async function openCacheMatch(cacheKey: string): Promise<{ cache?: Cache; cached?: Response }> {
  try {
    const cache = await self.caches.open(CACHE);
    const cached = await cache.match(cacheKey, { ignoreVary: true });
    return { cache, cached };
  } catch {
    // Lỗi Cache Storage thì rơi về tải thẳng từ mạng.
    return {};
  }
}

async function respondFromCacheOrNetwork(
  entry: PrecacheEntry,
  isNavigate: boolean,
  event: SwFetchEvent
): Promise<Response> {
  const firstNav = isNavigate && !repairedOnFirstNav;
  if (firstNav) repairedOnFirstNav = true;

  const { cache, cached } = await openCacheMatch(entry.cacheKey);
  if (cached) {
    if (firstNav) {
      event.waitUntil(cacheMissingEntries(false).catch(() => undefined));
    }
    return cached;
  }

  const { response, valid } = await fetchCheckedEntry(entry);
  const putPromise =
    cache && valid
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
      await withSharedShellLock(() => cacheMissingEntries(true));
      // Chỉ tự skipWaiting khi bản đang hoạt động đã mất /index.html; bình thường giữ prompt.
      if (broken) await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await writeActiveMarker().catch(() => undefined);
      await pruneIfIdle().catch(() => undefined);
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
