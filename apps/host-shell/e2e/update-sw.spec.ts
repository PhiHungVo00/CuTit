import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { readAppVersion } from '../scripts/version.mjs';
import { WELCOME_SEEN_STATE } from './welcome-state';

/**
 * Kiểm bằng service worker THẬT rằng bấm "Cập nhật" trên web sẽ chờ SW mới cài xong rồi tải lại lên bản mới (issue #386).
 * Tự dựng server tĩnh từ apps/host-shell/dist trên 127.0.0.1 cổng ngẫu nhiên.
 * Gateway e2e chỉ mở CORS cho http://localhost:${E2E_PORT} (playwright.config.ts + apps/gateway/src/app.ts),
 * nên test tự chặn GET /v1/app/version* bằng page.route kèm access-control-allow-origin: * thay vì ghi writeVersions.
 */
const DIST_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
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

let server: Server | undefined;
let baseUrl = '';
let v2 = false;
const pendingTimers = new Set<ReturnType<typeof setTimeout>>();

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
    let body = readFileSync(swPath, 'utf8');
    if (v2) {
      // Đổi revision của index.html trong precache để trình duyệt coi sw.js là bản mới
      const patched = body.replace(
        /(url\s*:\s*["']index\.html["']\s*,\s*revision\s*:\s*["'])([^"']+)(["'])/,
        '$1$2-e2e-v2$3'
      );
      if (patched === body) {
        res.writeHead(500);
        res.end('Không tìm thấy revision của index.html trong sw.js');
        return;
      }
      body = patched;
    }
    sendBody(req, res, body, {
      'content-type': MIME['.js'],
      'cache-control': 'no-store'
    });
    return;
  }

  if (target === indexPath) {
    let body = readFileSync(indexPath, 'utf8');
    if (v2) body = body.replace('</head>', '<meta name="e2e-version" content="2"></head>');
    const headers = { 'content-type': MIME['.html'], 'cache-control': 'no-store' };

    // Mô phỏng mạng chậm khi SW mới precache index.html
    if (v2 && req.headers['sec-fetch-dest'] !== 'document') {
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

  const body = readFileSync(target);
  sendBody(req, res, body, {
    'content-type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream'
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
    v2 = false;
  });

  test.afterAll(async () => {
    if (!server) return;
    for (const timer of pendingTimers) clearTimeout(timer);
    pendingTimers.clear();
    server.closeAllConnections?.();
    await new Promise<void>((resolveClose) => server!.close(() => resolveClose()));
  });

  test('bấm Cập nhật chờ SW mới cài xong (~12s) rồi tải lại lên v2 và không lặp thẻ tải lại', async ({ page }) => {
    // Origin ngẫu nhiên khác baseURL trong config nên tự gắn lại cờ bỏ qua màn chào/hướng dẫn
    const welcomeEntries = WELCOME_SEEN_STATE.origins[0]?.localStorage ?? [];
    await page.addInitScript((entries) => {
      for (const { name, value } of entries) localStorage.setItem(name, value);
    }, welcomeEntries);

    await page.route('**/v1/app/version*', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      // Khớp AppVersionResponseSchema; CORS mở cho origin ngẫu nhiên
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          channel: 'web',
          latestBuild: v2 ? build + 1 : build,
          latestVersion: v2 ? '99.0.0' : version,
          minBuild: 0,
          status: v2 ? 'update_available' : 'up_to_date',
          notes: null,
          apkFile: null,
          downloadUrl: null,
          checkAfterSec: 21_600
        })
      });
    });

    // 1. Mở v1, chờ SW sẵn sàng rồi tải lại để SW điều khiển trang
    await page.goto(`${baseUrl}/`);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    // 2. Bật v2, xóa bộ nhớ kiểm cập nhật (<30 phút) rồi mở lại để trang hỏi phiên bản và kéo SW mới
    v2 = true;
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
});
