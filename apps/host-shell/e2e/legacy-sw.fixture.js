// Service worker giả lập bản Workbox cũ (precache chung, lấy index.html từ /index.html khi thiếu cache)
const CACHE_NAME = `workbox-precache-v2-${self.location.origin}/`;
const INDEX_CACHE_KEY = `${self.location.origin}/index.html?__WB_REVISION__=legacy-e2e-x`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const res = await fetch('/index.html', { cache: 'reload' });
    if (!res.ok) throw new Error(`Legacy SW không precache được /index.html: ${res.status}`);
    // Bỏ cờ redirected như cleanRedirect của Workbox để navigate khi CÒN cache không bị ERR_FAILED
    const clean = new Response(await res.arrayBuffer(), {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers
    });
    await cache.put(INDEX_CACHE_KEY, clean);
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(INDEX_CACHE_KEY);
    if (cached) return cached;
    // Khi mất mục index.html: gọi /index.html -> gặp 308 -> "/" -> net::ERR_FAILED
    return fetch('/index.html');
  })());
});
