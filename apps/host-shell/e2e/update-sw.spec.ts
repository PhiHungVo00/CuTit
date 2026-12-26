import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { readAppVersion } from '../scripts/version.mjs';
import { WELCOME_SEEN_STATE } from './welcome-state';

/**
 * Kiểm bằng service worker THẬT rằng bấm "Cập nhật" chờ SW mới cài xong (issue #386) và tái hiện
 * lỗi xóa mất index.html trong precache khi server trả 308 cho /index.html (giống Cloudflare Pages).
 * Tự dựng server tĩnh từ apps/host-shell/dist trên 127.0.0.1 cổng ngẫu nhiên.
 * Gateway e2e chỉ mở CORS cho http://localhost:${E2E_PORT} (playwright.config.ts + apps/gateway/src/app.ts),
 * nên test tự chặn GET /v1/app/version* bằng page.route kèm access-control-allow-origin: *.
 */
const E2E_DIR = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = resolve(E2E_DIR, '../dist');
const LEGACY_SW_PATH = join(E2E_DIR, 'legacy-sw.fixture.js');
const PRECACHE_DELAY_MS = 12_000; // lâu hơn ngưỡng 8s cũ
const UPDATE_STATE_KEY = 'becutit.update';
const { build, version } = readAppVersion();

const MIME: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon'
};

interface RevisionedEntry {
  url: string;
  revision: string;
  index: number;
}

interface HeldGate {
  promise: Promise<void>;
  release: () => void;
  requested: boolean;
}

interface ServerState {
  release: 1 | 2 | 3;
  swMode: 'dist' | 'legacy';
  slowIndex: boolean;
  extraPatchUrl: string | null;
  heldPath: string | null;
  heldGate: HeldGate | null;
}

type TestWindow = Window & {
  __e2eV2?: ServiceWorker;
  __e2eV3?: ServiceWorker;
};

let server: Server | undefined;
let baseUrl = '';
const pendingTimers = new Set<ReturnType<typeof setTimeout>>();

function createState(): ServerState {
  return {
    release: 1,
    swMode: 'dist',
    slowIndex: false,
    extraPatchUrl: null,
    heldPath: null,
    heldGate: null
  };
}

let state: ServerState = createState();

function createHeldGate(): HeldGate {
  let release!: () => void;
  const promise = new Promise<void>((resolveGate) => {
    release = resolveGate;
  });
  return { promise, release, requested: false };
}

function resetState(): void {
  for (const timer of pendingTimers) clearTimeout(timer);
  pendingTimers.clear();
  state.heldGate?.release();
  state = createState();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Đọc các mục có revision theo cả định dạng generateSW ({url,revision}) lẫn injectManifest ({"revision":...,"url":...}) */
function findRevisionedEntries(swSource: string): RevisionedEntry[] {
  const entries: RevisionedEntry[] = [];
  const seen = new Set<string>();
  const pattern =
    /\{[^{}]*?(?:["']?url["']?\s*:\s*["']([^"']+)["']\s*,\s*["']?revision["']?\s*:\s*["']([^"']+)["']|["']?revision["']?\s*:\s*["']([^"']+)["']\s*,\s*["']?url["']?\s*:\s*["']([^"']+)["'])[^{}]*?\}/g;
  for (const match of swSource.matchAll(pattern)) {
    const url = match[1] ?? match[4];
    const revision = match[2] ?? match[3];
    if (!url || !revision || seen.has(url)) continue;
    seen.add(url);
    entries.push({ url, revision, index: match.index ?? 0 });
  }
  return entries.sort((a, b) => a.index - b.index);
}

/** Vá revision cho một mục trong sw.js (hỗ trợ cả thứ tự url trước và revision trước) */
function patchEntryRevision(swSource: string, targetUrl: string, suffix: string): string | null {
  const esc = escapeRegExp(targetUrl);
  const urlFirst = new RegExp(`(["']?url["']?\\s*:\\s*["']${esc}["']\\s*,\\s*["']?revision["']?\\s*:\\s*["'])([^"']+)(["'])`);
  const next1 = swSource.replace(urlFirst, `$1$2${suffix}$3`);
  if (next1 !== swSource) return next1;

  const revFirst = new RegExp(`(["']?revision["']?\\s*:\\s*["'])([^"']+)(["']\\s*,\\s*["']?url["']?\\s*:\\s*["']${esc}["'])`);
  const next2 = swSource.replace(revFirst, `$1$2${suffix}$3`);
  if (next2 !== swSource) return next2;

  return null;
}

/** Chọn một tệp có revision khác index.html, ưu tiên mục nằm SAU index.html trong manifest */
function pickHeldEntry(): RevisionedEntry {
  const swSource = readFileSync(join(DIST_DIR, 'sw.js'), 'utf8');
  const entries = findRevisionedEntries(swSource).filter((e) => existsSync(join(DIST_DIR, e.url)));
  const indexEntry = entries.find((e) => e.url === 'index.html');
  if (!indexEntry) throw new Error('Không tìm thấy mục index.html có revision trong dist/sw.js');
  const afterIndex = entries.filter((e) => e.index > indexEntry.index);
  const chosen = afterIndex[0] ?? entries.find((e) => e.url !== 'index.html');
  if (!chosen) throw new Error('Không tìm thấy mục revision khác index.html trong dist/sw.js');
  return chosen;
}

function sendBody(req: IncomingMessage, res: ServerResponse, body: string | Buffer, headers: Record<string, string>): void {
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  // Trang trống cùng origin, không chạy mã app (SW để đường /healthz* đi thẳng ra mạng)
  if (pathname === '/healthz-e2e') {
    sendBody(req, res, '<!doctype html><title>điều khiển</title>', { 'content-type': MIME['.html'] });
    return;
  }

  // Mô phỏng Cloudflare Pages: /index.html luôn chuyển hướng 308 -> /
  if (pathname === '/index.html') {
    res.writeHead(308, { location: '/', 'cache-control': 'no-store' });
    res.end();
    return;
  }

  // SPA fallback: đường không có tệp -> index.html; chặn thoát khỏi thư mục dist
  const candidate = resolve(DIST_DIR, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const hasFile = existsSync(candidate) && statSync(candidate).isFile();
  const target = hasFile ? candidate : join(DIST_DIR, 'index.html');
  const indexPath = join(DIST_DIR, 'index.html');
  const swPath = join(DIST_DIR, 'sw.js');

  if (target === swPath) {
    if (state.swMode === 'legacy') {
      sendBody(req, res, readFileSync(LEGACY_SW_PATH, 'utf8'), {
        'content-type': MIME['.js'],
        'cache-control': 'no-store'
      });
      return;
    }

    let body = readFileSync(swPath, 'utf8');
    if (state.release >= 2) {
      const suffix = `-e2e-v${state.release}`;
      const patchedIndex = patchEntryRevision(body, 'index.html', suffix);
      if (!patchedIndex) {
        res.writeHead(500);
        res.end('Không tìm thấy revision của index.html trong sw.js (đã thử cả generateSW và injectManifest)');
        return;
      }
      body = patchedIndex;

      if (state.extraPatchUrl) {
        const patchedExtra = patchEntryRevision(body, state.extraPatchUrl, suffix);
        if (!patchedExtra) {
          res.writeHead(500);
          res.end(`Không tìm thấy revision của ${state.extraPatchUrl} trong sw.js`);
          return;
        }
        body = patchedExtra;
      }
    }
    sendBody(req, res, body, {
      'content-type': MIME['.js'],
      'cache-control': 'no-store'
    });
    return;
  }

  if (target === indexPath) {
    let body = readFileSync(indexPath, 'utf8');
    if (state.release >= 2) {
      body = body.replace('</head>', `<meta name="e2e-version" content="${state.release}"></head>`);
    }
    const headers = { 'content-type': MIME['.html'], 'cache-control': 'no-store' };

    // Mô phỏng mạng chậm khi SW mới precache index.html
    if (state.slowIndex && req.headers['sec-fetch-dest'] !== 'document') {
      const timer = setTimeout(() => {
        pendingTimers.delete(timer);
        if (!res.writableEnded && !res.destroyed) sendBody(req, res, body, headers);
      }, PRECACHE_DELAY_MS);
      pendingTimers.add(timer);
      res.on('close', () => {
        if (!res.writableEnded) {
          clearTimeout(timer);
          pendingTimers.delete(timer);
        }
      });
      return;
    }

    sendBody(req, res, body, headers);
    return;
  }

  const sendAsset = () => {
    if (res.writableEnded || res.destroyed) return;
    sendBody(req, res, readFileSync(target), {
      'content-type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store'
    });
  };

  if (state.heldGate && state.heldPath === pathname) {
    const gate = state.heldGate;
    gate.requested = true;
    void gate.promise.then(sendAsset);
    return;
  }

  sendAsset();
}

async function setupPage(page: Page, offerUpdate = false): Promise<void> {
  // Origin ngẫu nhiên khác baseURL trong config nên tự gắn lại cờ bỏ qua màn chào/hướng dẫn
  const welcomeEntries = WELCOME_SEEN_STATE.origins[0]?.localStorage ?? [];
  await page.addInitScript((entries) => {
    for (const { name, value } of entries) localStorage.setItem(name, value);
  }, welcomeEntries);

  await page.route('**/v1/app/version*', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const hasUpdate = offerUpdate && state.release >= 2;
    // Khớp AppVersionResponseSchema; CORS mở cho origin ngẫu nhiên
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        channel: 'web',
        latestBuild: hasUpdate ? build + 1 : build,
        latestVersion: hasUpdate ? '99.0.0' : version,
        minBuild: 0,
        status: hasUpdate ? 'update_available' : 'up_to_date',
        notes: null,
        apkFile: null,
        downloadUrl: null,
        checkAfterSec: 21_600
      })
    });
  });
}

async function waitForControllingSw(page: Page): Promise<void> {
  await page.goto(`${baseUrl}/`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

async function hasIndexHtmlEntry(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        if (new URL(req.url).pathname === '/index.html') return true;
      }
    }
    return false;
  });
}

async function hasV3IndexEntry(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const u = new URL(req.url);
        if (u.pathname !== '/index.html' && u.pathname !== '/') continue;
        const rev = u.searchParams.get('__WB_REVISION__') ?? u.searchParams.get('__rev') ?? '';
        if (rev.endsWith('-e2e-v3')) return true;
      }
    }
    return false;
  });
}

test.describe('Cập nhật web bằng service worker thật (issue #386)', () => {
  test.setTimeout(120_000);

  test.beforeAll(async () => {
    server = createServer(handleRequest);
    await new Promise<void>((resolveListen, rejectListen) => {
      server!.once('error', rejectListen);
      server!.listen(0, '127.0.0.1', () => resolveListen());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Không lấy được cổng server e2e');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  test.beforeEach(() => {
    resetState();
  });

  test.afterEach(() => {
    resetState();
  });

  test.afterAll(async () => {
    if (!server) return;
    resetState();
    server.closeAllConnections?.();
    await new Promise<void>((resolveClose) => server!.close(() => resolveClose()));
  });

  test('bấm Cập nhật chờ SW mới cài xong (~12s) rồi tải lại lên v2 và không lặp thẻ tải lại', async ({ page }) => {
    await setupPage(page, true);

    // 1. Mở v1, chờ SW sẵn sàng rồi tải lại để SW điều khiển trang
    await waitForControllingSw(page);

    // 2. Bật v2, xóa bộ nhớ kiểm cập nhật (<30 phút) rồi mở lại để trang hỏi phiên bản và kéo SW mới
    state.release = 2;
    state.slowIndex = true;
    await page.evaluate((key) => localStorage.removeItem(key), UPDATE_STATE_KEY);
    const versionChecked = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/v1/app/version' && r.request().method() === 'GET'
    );
    await page.goto(`${baseUrl}/`);
    await versionChecked;

    // 3. Thẻ "Có bản mới" hiện -> bấm "Cập nhật" (hoặc "Tải lại") -> thấy "Đang tải bản mới…"
    const prompt = page.getByRole('dialog', { name: /^Có bản mới/ });
    await expect(prompt).toBeVisible({ timeout: 15_000 });
    await prompt.getByRole('button', { name: /^(Cập nhật|Tải lại)$/ }).click();
    await expect(page.getByRole('dialog', { name: 'Đang tải bản mới…', exact: true })).toBeVisible({ timeout: 10_000 });

    // 4. Chờ SW mới cài xong (~12s) và tự tải lại sang index.html v2
    await expect(page.locator('meta[name="e2e-version"]')).toHaveAttribute('content', '2', { timeout: 60_000 });

    // 5. Không còn SW chờ/đang cài và thẻ tải lại của SW không lặp lại.
    // Lưu ý: chỉ kiểm "Có bản mới — tải lại?" (webReload) vì bundle JS trong dist không đổi VITE_APP_BUILD,
    // nên localStorage vẫn giữ latestBuild = build + 1 và nhắc mềm "Có bản mới" sẽ tính build < latestBuild.
    await expect.poll(() => page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return {
        controlled: !!navigator.serviceWorker.controller,
        waiting: !!reg?.waiting,
        installing: !!reg?.installing
      };
    })).toEqual({ controlled: true, waiting: false, installing: false });
    await page.waitForTimeout(1500);
    await expect(page.getByRole('dialog', { name: 'Có bản mới — tải lại?', exact: true })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Đang tải bản mới…', exact: true })).toHaveCount(0);
  });

  test('A: mất /index.html trong mọi cache vẫn mở được /cai-dat và ghi lại vào cache', async ({ page }) => {
    await setupPage(page);
    await waitForControllingSw(page);

    const deleted = await page.evaluate(async () => {
      let count = 0;
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          if (new URL(req.url).pathname === '/index.html') {
            if (await cache.delete(req)) count++;
          }
        }
      }
      return count;
    });
    expect(deleted).toBeGreaterThan(0);

    await page.goto(`${baseUrl}/cai-dat`);
    await expect(page.getByRole('heading', { name: 'Cài đặt', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => hasIndexHtmlEntry(page), { timeout: 10_000 }).toBe(true);
  });

  test('B: v2 kích hoạt giữa lúc v3 đang cài không được làm hỏng /cai-dat khi v3 kích hoạt', async ({ page: appPage, context }) => {
    const heldEntry = pickHeldEntry();
    state.extraPatchUrl = heldEntry.url;
    await setupPage(appPage);

    // 1. v1 điều khiển trang
    await waitForControllingSw(appPage);
    // Điều khiển từ trang trống: trang app tự tải lại khi SW đổi quyền nên sẽ mất tham chiếu v2/v3
    const page = await context.newPage();
    await setupPage(page);
    await page.goto(`${baseUrl}/healthz-e2e`);
    await appPage.close();

    // 2. Đưa v2 vào trạng thái waiting và giữ tham chiếu tới v2
    state.release = 2;
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) throw new Error('Chưa đăng ký SW v1');
      await reg.update();
    });
    await expect.poll(() => page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.waiting) return false;
      (window as TestWindow).__e2eV2 = reg.waiting;
      return true;
    }), { timeout: 20_000 }).toBe(true);

    // 3. Bật v3 và giữ một tệp đổi revision nằm sau index.html
    const gate = createHeldGate();
    state.release = 3;
    state.heldPath = `/${heldEntry.url.replace(/^\.?\//, '')}`;
    state.heldGate = gate;

    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) throw new Error('Mất registration khi gọi update v3');
      void reg.update().catch(() => undefined);
    });
    await expect.poll(() => page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.installing) return false;
      (window as TestWindow).__e2eV3 = reg.installing;
      return true;
    }), { timeout: 15_000 }).toBe(true);

    await expect.poll(() => gate.requested, { timeout: 15_000 }).toBe(true);
    await expect.poll(() => hasV3IndexEntry(page), { timeout: 15_000 }).toBe(true);

    // 4. Kích hoạt v2 trực tiếp trong lúc v3 vẫn đang cài
    const v3StateBefore = await page.evaluate(() => (window as TestWindow).__e2eV3?.state ?? null);
    expect(v3StateBefore).toBe('installing');
    await page.evaluate(() => (window as TestWindow).__e2eV2?.postMessage({ type: 'SKIP_WAITING' }));
    await expect.poll(() => page.evaluate(() => (window as TestWindow).__e2eV2?.state ?? null), {
      timeout: 15_000
    }).toBe('activated');

    // Trên bản Workbox cũ phải xác nhận v2 thực sự đã xóa mất index.html của v3 đang cài
    const isLegacyWorkbox = await page.evaluate(async () =>
      (await caches.keys()).some((name) => name.startsWith('workbox-precache-'))
    );
    if (isLegacyWorkbox) {
      await expect.poll(() => hasV3IndexEntry(page), { timeout: 5_000 }).toBe(false);
    } else {
      expect(await hasV3IndexEntry(page)).toBe(true);
    }

    // 5. Thả tệp bị giữ, kích hoạt v3 rồi mở /cai-dat
    gate.release();
    await expect.poll(() => page.evaluate(() => (window as TestWindow).__e2eV3?.state ?? null), {
      timeout: 20_000
    }).toMatch(/^(installed|activating|activated)$/);

    await page.evaluate(() => {
      const w = (window as TestWindow).__e2eV3;
      if (w && w.state === 'installed') w.postMessage({ type: 'SKIP_WAITING' });
    });
    await expect.poll(() => page.evaluate(() => (window as TestWindow).__e2eV3?.state ?? null), {
      timeout: 15_000
    }).toBe('activated');

    await page.goto(`${baseUrl}/cai-dat`);
    await expect(page.locator('meta[name="e2e-version"]')).toHaveAttribute('content', '3', { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Cài đặt', exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test('C: máy đang hỏng bởi SW Workbox cũ tự hồi phục khi chuyển sang dist/sw.js mà không cần bấm', async ({ page, context }) => {
    state.swMode = 'legacy';
    await setupPage(page);
    await waitForControllingSw(page);

    // Giữ nguyên tab đầu do SW cũ điều khiển suốt test để chỉ có skipWaiting mới hồi phục được
    const deleted = await page.evaluate(async () => {
      const cacheName = `workbox-precache-v2-${location.origin}/`;
      const cache = await caches.open(cacheName);
      let count = 0;
      for (const req of await cache.keys()) {
        if (new URL(req.url).pathname === '/index.html') {
          if (await cache.delete(req)) count++;
        }
      }
      return count;
    });
    expect(deleted).toBe(1);

    const navPage = await context.newPage();
    await setupPage(navPage);
    await expect(navPage.goto(`${baseUrl}/cai-dat`, { timeout: 10_000 })).rejects.toThrow(/ERR_FAILED/);

    // Đổi server sang dist/sw.js thật; chỉ thử tải lại /cai-dat vài lần, không thao tác người dùng
    state.swMode = 'dist';
    await expect.poll(async () => {
      try {
        await navPage.goto(`${baseUrl}/cai-dat`, { timeout: 10_000 });
        await navPage.getByRole('heading', { name: 'Cài đặt', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
        return true;
      } catch {
        return false;
      }
    }, {
      timeout: 20_000,
      intervals: [1_500, 2_000, 3_000, 4_000]
    }).toBe(true);
  });
});
