#!/usr/bin/env node
/**
 * Chụp màn hình bản build web của app Bé Cu Tít bằng Playwright với Gateway tạm (PGlite trong RAM).
 * - Chỉ theme sáng (theo QUY-TAC-CHU-DU-AN.md).
 * - Ba cỡ: Pixel 7 (412×915), điện thoại nhỏ (320×640), desktop 3 cột (1440×900).
 * - An toàn cho repo công khai: không đọc ~/.becutit/gateway.env, không khóa AI, không Sentry,
 *   không lưu/in token hoặc mã khôi phục.
 *
 * Biến môi trường đầu vào:
 *   SHOT_ROUTES          Danh sách route cách nhau bởi dấu phẩy (mặc định: /,/luyen-tap-chung,/xung-ho,/on-tap,/ho-so)
 *   SHOT_LANG            'vi' | 'en' (mặc định: 'vi')
 *   SHOT_OUT_DIR         Thư mục lưu ảnh + manifest.json (mặc định: apps/host-shell/shots-may-ao)
 *   SHOT_GATEWAY_PORT    Cổng Gateway tạm (mặc định: 4024)
 *   SHOT_UI_PORT         Cổng vite preview tạm (mặc định: 4195)
 *   SHOT_CHROME_CHANNEL  Kênh trình duyệt Playwright (mặc định: 'chrome'; đặt rỗng để dùng Chromium của Playwright)
 *
 * Sử dụng thư viện @playwright/test (Apache-2.0, Microsoft Corp. — https://github.com/microsoft/playwright).
 * Tham khảo cách khởi động Gateway/vite và cấu hình localStorage từ các tệp nội bộ của repo:
 *   apps/host-shell/playwright.config.ts, apps/host-shell/e2e/anh-duyet.spec.ts,
 *   apps/host-shell/e2e/a11y.spec.ts, apps/host-shell/e2e/welcome-state.ts,
 *   apps/host-shell/e2e/reset-versions.mjs, apps/host-shell/e2e/global-setup.ts.
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const HOST_DIR = join(REPO_ROOT, 'apps', 'host-shell');
const GATEWAY_ENTRY = join(REPO_ROOT, 'apps', 'gateway', 'dist', 'index.js');
const HOST_DIST_INDEX = join(HOST_DIR, 'dist', 'index.html');
const HOST_DIST_HEADERS = join(HOST_DIR, 'dist', '_headers');

const DEFAULT_ROUTES = '/,/luyen-tap-chung,/xung-ho,/on-tap,/ho-so';
const MAX_ROUTES = 30;
const GATEWAY_READY_TIMEOUT_MS = 180_000;
const UI_READY_TIMEOUT_MS = 120_000;
const MAX_LOG_BUFFER_BYTES = 8 * 1024;

function redact(text) {
  return String(text ?? '')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/("(?:recoveryCode|accessToken|refreshToken)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/([?&]sig=)[^&\s"']+/gi, '$1[REDACTED]');
}

function parsePort(raw, fallback, name) {
  if (!raw || !raw.trim()) return fallback;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 1024 || n > 65535) {
    throw new Error(`${name} không hợp lệ (phải là số nguyên 1024–65535): ${raw}`);
  }
  return n;
}

function parseLanguage(raw) {
  const value = (raw || 'vi').trim().toLowerCase();
  if (value !== 'vi' && value !== 'en') {
    throw new Error(`SHOT_LANG chỉ chấp nhận "vi" hoặc "en", nhận được: ${raw}`);
  }
  return value;
}

function parseRoutes(raw, uiOrigin) {
  const items = (raw || DEFAULT_ROUTES)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (items.length === 0) {
    throw new Error('SHOT_ROUTES trống sau khi tách và lọc.');
  }
  if (items.length > MAX_ROUTES) {
    throw new Error(`SHOT_ROUTES vượt giới hạn ${MAX_ROUTES} route (nhận được ${items.length}).`);
  }

  for (const route of items) {
    if (/[\x00-\x1f\x7f]/.test(route) || !/^\/(?!\/)[^\s\\<>]*$/.test(route)) {
      throw new Error(`Route không hợp lệ (phải bắt đầu bằng một dấu / và không chứa khoảng trắng/ký tự điều khiển): ${route}`);
    }
    const parsed = new URL(route, uiOrigin);
    if (parsed.origin !== uiOrigin) {
      throw new Error(`Route vượt khỏi origin của ứng dụng: ${route}`);
    }
  }
  return items;
}

function slugForRoute(route, index) {
  const pathOnly = route.split(/[?#]/, 1)[0];
  const base = pathOnly === '/' ? 'hoc' : pathOnly.slice(1).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'route';
  return `${String(index + 1).padStart(2, '0')}-${base}`;
}

function buildBaseEnv() {
  const allowKeys = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'USERPROFILE', 'SystemRoot', 'PATHEXT', 'LANG', 'LC_ALL'];
  const env = {};
  for (const key of allowKeys) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

function createLogBuffer() {
  let content = '';
  return {
    append(chunk) {
      const next = content + redact(chunk.toString('utf8'));
      content = next.length > MAX_LOG_BUFFER_BYTES ? next.slice(-MAX_LOG_BUFFER_BYTES) : next;
    },
    text() {
      return content.trim();
    }
  };
}

async function waitForHttpOk(url, timeoutMs, label, proc, logs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null || proc.signalCode !== null) {
      const reason = proc.signalCode ?? `mã ${proc.exitCode}`;
      const detail = logs.text();
      throw new Error(`${label} thoát sớm (${reason}).${detail ? `\n${detail}` : ''}`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      await res.body?.cancel();
      if (res.ok) return;
    } catch {
      // Server chưa sẵn sàng
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  const detail = logs.text();
  throw new Error(`Hết thời gian chờ ${label} (${timeoutMs} ms).${detail ? `\n${detail}` : ''}`);
}

async function stopProcess(proc) {
  if (!proc || proc.exitCode !== null || proc.killed) return;
  await new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        /* tiến trình đã dừng */
      }
      resolveStop();
    }, 5_000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolveStop();
    });
    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolveStop();
    }
  });
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

async function main() {
  for (const [label, file] of [
    ['Gateway dist', GATEWAY_ENTRY],
    ['Host Shell dist/index.html', HOST_DIST_INDEX],
    ['Host Shell dist/_headers', HOST_DIST_HEADERS]
  ]) {
    if (!existsSync(file)) {
      throw new Error(`Thiếu tệp build (${label}): ${file}. Hãy build host-shell và gateway trước.`);
    }
  }

  const gatewayPort = parsePort(process.env.SHOT_GATEWAY_PORT, 4024, 'SHOT_GATEWAY_PORT');
  const uiPort = parsePort(process.env.SHOT_UI_PORT, 4195, 'SHOT_UI_PORT');
  if (gatewayPort === uiPort) {
    throw new Error(`SHOT_GATEWAY_PORT và SHOT_UI_PORT phải khác nhau (đều là ${gatewayPort}).`);
  }
  const gatewayOrigin = `http://localhost:${gatewayPort}`;
  const uiOrigin = `http://localhost:${uiPort}`;
  const lang = parseLanguage(process.env.SHOT_LANG);
  const routes = parseRoutes(process.env.SHOT_ROUTES, uiOrigin);
  const outDir = resolve(process.env.SHOT_OUT_DIR || join(HOST_DIR, 'shots-may-ao'));
  const chromeChannel = process.env.SHOT_CHROME_CHANNEL === undefined ? 'chrome' : process.env.SHOT_CHROME_CHANNEL.trim();

  const hostRequire = createRequire(join(HOST_DIR, 'package.json'));
  const { chromium, devices } = hostRequire('@playwright/test');
  const vitePkgPath = hostRequire.resolve('vite/package.json');
  const viteBin = join(dirname(vitePkgPath), 'bin', 'vite.js');
  if (!existsSync(viteBin)) {
    throw new Error(`Không tìm thấy Vite CLI tại: ${viteBin}`);
  }

  mkdirSync(outDir, { recursive: true });
  const tempDir = mkdtempSync(join(tmpdir(), 'becutit-shot-'));
  const versionsFile = join(tempDir, 'app-versions.json');
  const zero = { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null };
  writeFileSync(versionsFile, JSON.stringify({ web: zero, play: zero, apk: zero }));

  for (const sub of ['blobs', 'tts-audio', 'media']) {
    mkdirSync(join(tempDir, sub), { recursive: true });
  }

  const baseEnv = buildBaseEnv();
  const gwLogs = createLogBuffer();
  const uiLogs = createLogBuffer();
  let gwProc = null;
  let uiProc = null;
  let browser = null;

  const cleanup = async () => {
    if (browser) {
      await browser.close().catch(() => {});
      browser = null;
    }
    await stopProcess(uiProc);
    await stopProcess(gwProc);
    rmSync(tempDir, { recursive: true, force: true });
  };

  const onSignal = (sig) => {
    console.error(`Nhận tín hiệu ${sig}, đang dọn dẹp...`);
    void cleanup().finally(() => process.exit(130));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    console.log(`Cấu hình: lang=${lang}, theme=light, routes=${routes.join(',')}`);
    console.log(`Thư mục đầu ra: ${outDir}`);

    gwProc = spawn(process.execPath, [GATEWAY_ENTRY], {
      cwd: REPO_ROOT,
      env: {
        ...baseEnv,
        NODE_ENV: 'development',
        HOST: 'localhost',
        PORT: String(gatewayPort),
        PGLITE_DIR: 'memory://',
        CORS_ORIGIN: uiOrigin,
        GEMINI_API_KEY: '',
        BECUTIT_ENV_FILE: join(tempDir, 'khong-co-tep.env'),
        BLOB_DIR: join(tempDir, 'blobs'),
        TTS_AUDIO_DIR: join(tempDir, 'tts-audio'),
        MEDIA_DIR: join(tempDir, 'media'),
        APP_VERSIONS_FILE: versionsFile,
        APP_VERSIONS_TTL_MS: '0',
        MAIL_PROVIDER: 'none',
        PUSH_PROVIDER: 'none',
        TURN_PROVIDER: 'none',
        ADMIN_API_ENABLED: 'false',
        AUTH_RATE_LIMIT_PER_MINUTE: '1000',
        RATE_LIMIT_PER_MINUTE: '1000',
        APP_VERSION_RATE_LIMIT_PER_MINUTE: '1000',
        WS_RATE_LIMIT_PER_MINUTE: '1000'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    gwProc.stdout.on('data', (d) => gwLogs.append(d));
    gwProc.stderr.on('data', (d) => gwLogs.append(d));

    await waitForHttpOk(`${gatewayOrigin}/healthz`, GATEWAY_READY_TIMEOUT_MS, 'Gateway', gwProc, gwLogs);

    // Làm nóng PGlite và chạy migration bằng một tài khoản khách dùng một lần; bỏ ngay nội dung trả về (không đọc, không in token/mã khôi phục)
    const warmup = await fetch(`${gatewayOrigin}/v1/auth/guest`, {
      method: 'POST',
      signal: AbortSignal.timeout(170_000)
    });
    await warmup.body?.cancel();
    if (!warmup.ok) {
      throw new Error(`Làm nóng Gateway thất bại: HTTP ${warmup.status}`);
    }
    console.log(`Gateway sẵn sàng (warmup HTTP ${warmup.status}).`);

    uiProc = spawn(
      process.execPath,
      [viteBin, 'preview', '--host', 'localhost', '--port', String(uiPort), '--strictPort'],
      {
        cwd: HOST_DIR,
        env: { ...baseEnv, NODE_ENV: 'production', NO_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );
    uiProc.stdout.on('data', (d) => uiLogs.append(d));
    uiProc.stderr.on('data', (d) => uiLogs.append(d));

    await waitForHttpOk(`${uiOrigin}/`, UI_READY_TIMEOUT_MS, 'vite preview', uiProc, uiLogs);
    console.log(`UI preview sẵn sàng tại ${uiOrigin}.`);

    const locale = lang === 'en' ? 'en-US' : 'vi-VN';
    const profiles = [
      {
        id: 'pixel-7',
        label: 'Pixel 7 (412×915)',
        contextOptions: {
          ...devices['Pixel 7'],
          locale,
          colorScheme: 'light',
          reducedMotion: 'reduce',
          baseURL: uiOrigin
        }
      },
      {
        id: 'phone-320',
        label: 'Điện thoại 320px (320×640)',
        contextOptions: {
          ...devices['Pixel 7'],
          viewport: { width: 320, height: 640 },
          deviceScaleFactor: 2,
          locale,
          colorScheme: 'light',
          reducedMotion: 'reduce',
          baseURL: uiOrigin
        }
      },
      {
        id: 'desktop',
        label: 'Desktop 3 cột (1440×900)',
        contextOptions: {
          viewport: { width: 1440, height: 900 },
          deviceScaleFactor: 1,
          isMobile: false,
          hasTouch: false,
          locale,
          colorScheme: 'light',
          reducedMotion: 'reduce',
          baseURL: uiOrigin
        }
      }
    ];

    browser = await chromium.launch({
      headless: true,
      ...(chromeChannel ? { channel: chromeChannel } : {})
    });

    const results = [];

    for (const profile of profiles) {
      const profileDir = join(outDir, profile.id);
      mkdirSync(profileDir, { recursive: true });
      const context = await browser.newContext(profile.contextOptions);

      await context.addInitScript(({ language }) => {
        localStorage.setItem('becutit.welcome', '1');
        localStorage.setItem('becutit.learner-tour', '1');
        localStorage.setItem(
          'becutit.device',
          JSON.stringify({ version: 1, state: { theme: 'light', seenBubbleIntro: true, reducedMotion: true } })
        );
        try {
          const existing = JSON.parse(localStorage.getItem('becutit.learner') || 'null');
          if (existing && typeof existing === 'object' && existing.state && typeof existing.state === 'object') {
            existing.state.languageChosen = true;
            existing.state.preferences = { ...(existing.state.preferences || {}), uiLanguage: language };
            localStorage.setItem('becutit.learner', JSON.stringify(existing));
          } else {
            localStorage.setItem(
              'becutit.learner',
              JSON.stringify({ version: 4, state: { languageChosen: true, preferences: { uiLanguage: language } } })
            );
          }
        } catch {
          localStorage.setItem(
            'becutit.learner',
            JSON.stringify({ version: 4, state: { languageChosen: true, preferences: { uiLanguage: language } } })
          );
        }
      }, { language: lang });

      const page = await context.newPage();
      let activeErrors = [];
      page.on('pageerror', (err) => activeErrors.push(`pageerror: ${redact(err.message).slice(0, 240)}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          activeErrors.push(`console: ${redact(msg.text()).slice(0, 240)}`);
        }
      });

      for (const [idx, route] of routes.entries()) {
        activeErrors = [];
        const fileName = `${slugForRoute(route, idx)}.png`;
        const relativePath = `${profile.id}/${fileName}`;
        const fullPath = join(profileDir, fileName);

        await page.goto(route, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});

        const headingLocator = page.locator('main h1').first();
        let headingVisible = true;
        try {
          await headingLocator.waitFor({ state: 'visible', timeout: 15_000 });
        } catch {
          headingVisible = false;
        }

        await page.locator('.screen-fallback').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
        await page.locator('main [aria-busy="true"]').first().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
        await page.evaluate(async () => {
          await document.fonts.ready;
          const imgs = Array.from(document.querySelectorAll('main img'));
          await Promise.all(
            imgs.map((img) =>
              img.complete
                ? Promise.resolve()
                : new Promise((res) => {
                    const timer = setTimeout(res, 4_000);
                    img.addEventListener('load', () => { clearTimeout(timer); res(); }, { once: true });
                    img.addEventListener('error', () => { clearTimeout(timer); res(); }, { once: true });
                  })
            )
          );
        }).catch(() => {});
        await page.waitForTimeout(500);

        const meta = await page.evaluate(() => {
          const main = document.querySelector('.shell-main') || document.querySelector('main');
          const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
          const mainOverflow = main ? main.scrollWidth > main.clientWidth + 1 : false;
          const h1 = document.querySelector('main h1');
          return {
            theme: document.documentElement.getAttribute('data-theme') || 'unknown',
            documentLang: document.documentElement.lang || 'unknown',
            heading: h1 ? h1.textContent?.trim() || '' : '',
            horizontalOverflow: docOverflow || mainOverflow
          };
        });

        await page.screenshot({ path: fullPath, fullPage: true, animations: 'disabled' });
        console.log(
          `[${profile.id}] ${route} -> ${relativePath} (theme=${meta.theme}, lang=${meta.documentLang}, overflow=${meta.horizontalOverflow}, h1=${headingVisible ? 'ok' : 'missing'})`
        );

        results.push({
          size: profile.id,
          sizeLabel: profile.label,
          route,
          file: relativePath,
          theme: meta.theme,
          documentLang: meta.documentLang,
          headingVisible,
          heading: meta.heading,
          horizontalOverflow: meta.horizontalOverflow,
          errors: activeErrors
        });
      }

      await context.close();
    }

    const manifest = {
      generatedAt: new Date().toISOString(),
      language: lang,
      theme: 'light',
      gatewayMode: 'pglite-memory-no-ai',
      routes,
      sizes: profiles.map((p) => ({ id: p.id, label: p.label })),
      screenshots: results
    };
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

    if (process.env.GITHUB_STEP_SUMMARY) {
      const lines = [
        '## Ảnh chụp màn hình app (theme sáng)',
        '',
        `- Ngôn ngữ: \`${lang}\``,
        `- Gateway: tạm (PGlite trong RAM, không khóa AI, không dữ liệu thật)`,
        `- Số ảnh: ${results.length}`,
        '',
        '| Cỡ | Route | Tệp | Theme | Tràn ngang | Tiêu đề `h1` | Lỗi console/page |',
        '|---|---|---|---|---|---|---|'
      ];
      for (const r of results) {
        lines.push(
          `| ${escapeCell(r.size)} | \`${escapeCell(r.route)}\` | \`${escapeCell(r.file)}\` | ${escapeCell(r.theme)} | ${r.horizontalOverflow ? '⚠️ Có' : 'Không'} | ${r.headingVisible ? escapeCell(r.heading || 'Có') : '⚠️ Thiếu'} | ${r.errors.length} |`
        );
      }
      lines.push('');
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
    }

    console.log(`Hoàn tất: đã chụp ${results.length} ảnh.`);
    const blank = results.filter((r) => !r.headingVisible);
    if (blank.length) {
      throw new Error(`Màn thiếu tiêu đề h1 (ảnh có thể trống): ${blank.map((r) => `${r.size} ${r.route}`).join(', ')}`);
    }
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await cleanup();
  }
}

main().catch((err) => {
  console.error(redact(err instanceof Error ? err.stack || err.message : String(err)));
  process.exit(1);
});
