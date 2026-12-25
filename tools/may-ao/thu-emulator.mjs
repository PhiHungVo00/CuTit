import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const appId = 'vn.edu.uit.becutit';
const guestPath = '/v1/auth/guest';
const syncPath = '/v1/sync';
const statuses = new Map([[guestPath, 0], [syncPath, 0]]);
const successful = new Set();
const temp = process.env.RUNNER_TEMP;

function adb(...args) {
  const slowAdbCommand = args[0] === 'install' ||
    (args[0] === 'shell' && args[1] === 'am' && args[2] === 'start');
  return execFileSync('adb', ['-s', 'emulator-5554', ...args], {
    timeout: slowAdbCommand ? 120_000 : 30_000,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function waitFor(check, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  do {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // ADB hoặc WebView có thể chưa sẵn sàng.
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error('Hết thời gian chờ');
}

// CDP chỉ trả boolean từ trang. Không thu DOM dump, console, request body hay headers.
async function evaluate(fn, ...args) {
  const expression = `(${fn})(${args.map((arg) => JSON.stringify(arg)).join(',')})`;
  const { result } = await new Promise((resolve, reject) => {
    const id = ++commandId;
    const signal = AbortSignal.timeout(5_000);
    signal.addEventListener('abort', () => reject(new Error('CDP hết thời gian chờ')), { once: true });
    const receive = (event) => {
      const response = JSON.parse(event.data);
      if (response.id !== id) return;
      socket.removeEventListener('message', receive);
      if (response.error || response.result?.exceptionDetails) reject(new Error('Runtime.evaluate thất bại'));
      else resolve(response.result);
    };
    socket.addEventListener('message', receive, { signal });
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
  });
  return result.value === true;
}

// Chạy trong WebView. Chỉ thao tác trên phần tử đang hiển thị.
function checkElement(selector, labels, click) {
  const element = Array.from(document.querySelectorAll(selector)).find((candidate) =>
    candidate.getClientRects().length > 0 && getComputedStyle(candidate).visibility === 'visible' &&
    (!labels.length || labels.includes(candidate.textContent.trim()))
  );
  if (!element || (click && element.disabled)) return false;
  if (click) element.click();
  return true;
}

const visible = (selector, ...labels) => evaluate(checkElement, selector, labels, false);
const click = (selector, ...labels) => waitFor(() => evaluate(checkElement, selector, labels, true));
const onPage = (path) => waitFor(() => evaluate((expected) => location.pathname === expected, path));

async function screenshot(name, path) {
  // Chỉ chụp màn Học và form xác thực trống, ngoài màn có mã khôi phục.
  const safeToCapture = await evaluate(async (expected) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return location.pathname === expected && !document.querySelector('[data-testid="recovery-code"]');
  }, path);
  if (!safeToCapture) throw new Error('Màn hình chưa sẵn sàng để chụp');
  const directory = join(temp, 'cutit-smoke-screenshots');
  const png = adb('exec-out', 'screencap', '-p');
  if (!png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw new Error('Ảnh PNG không hợp lệ');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.png`), png);
}

let gateway;
let forwardedPort;
let socket;
let commandId = 0;
let phase = 'Chuẩn bị runner';

try {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || !temp) {
    throw new Error('Cần runner Linux của GitHub Actions');
  }
  if (adb('shell', 'getprop', 'ro.kernel.qemu').toString().trim() !== '1' ||
      adb('shell', 'getprop', 'ro.build.version.sdk').toString().trim() !== '35') {
    throw new Error('Thiết bị phải là giả lập Android 35');
  }

  phase = 'Khởi động Gateway thử với PGlite trong RAM';
  process.env.BECUTIT_ENV_FILE = join(temp, 'cutit-smoke-no-env-file');
  const { loadConfig } = await import('../../apps/gateway/dist/config.js');
  const { buildApp } = await import('../../apps/gateway/dist/app.js');
  const config = loadConfig({
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '4020',
    PGLITE_DIR: 'memory://',
    AUTH_REQUIRED: 'true',
    CORS_ORIGIN: 'https://localhost,http://localhost,capacitor://localhost',
    BLOB_DIR: join(temp, 'cutit-smoke-blobs'),
    PUSH_PROVIDER: 'none',
    TURN_PROVIDER: 'none'
  });
  gateway = await buildApp(config, { logger: false });
  gateway.addHook('onResponse', async (request, reply) => {
    const path = request.routeOptions.url;
    if (request.method !== 'POST' || !statuses.has(path)) return;
    const status = reply.statusCode;
    statuses.set(path, status);
    if (status >= 200 && status < 300) successful.add(path);
    console.log(`POST ${path} → ${status}`);
  });
  await gateway.listen({ host: config.HOST, port: config.PORT });

  phase = 'Cài APK và mở MainActivity';
  adb('install', 'apps/host-shell/android/app/build/outputs/apk/play/debug/app-play-debug.apk');
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('shell', 'wm', 'dismiss-keyguard');
  adb('shell', 'am', 'start', '-W', '-n', `${appId}/.MainActivity`);

  phase = 'Kết nối DevTools với WebView Android';
  const wsUrl = await waitFor(async () => {
    try {
      if (!forwardedPort) {
        const pid = adb('shell', 'pidof', appId).toString().trim();
        if (!/^\d+$/.test(pid)) return false;
        forwardedPort = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`).toString().trim();
      }
      const response = await fetch(`http://127.0.0.1:${forwardedPort}/json`, { signal: AbortSignal.timeout(1_500) });
      const targets = await response.json();
      const target = targets.find(({ type, url }) => type === 'page' && /^https?:\/\/localhost\//.test(url));
      if (!target?.webSocketDebuggerUrl) return false;
      const { pathname } = new URL(target.webSocketDebuggerUrl);
      return `ws://127.0.0.1:${forwardedPort}${pathname}`;
    } catch {
      return false;
    }
  });
  socket = new WebSocket(wsUrl);
  await waitFor(() => socket.readyState === WebSocket.OPEN, 5_000);
  await waitFor(() => evaluate(() => window.Capacitor?.getPlatform() === 'android'));

  phase = 'Đi qua màn chào và kiểm tra trang Học';
  await click('dialog[open].welcome-sheet button', 'Học thử, chưa cần tài khoản', 'Try it first, no account yet');
  await click('dialog[open].learner-spotlight button', 'Bỏ qua', 'Skip');
  await onPage('/');
  await waitFor(() => visible('h1', 'Chào bạn!', 'Hi there!'));
  await screenshot('01-trang-hoc', '/');

  phase = 'Mở Hồ sơ → Cài đặt → Tài khoản';
  await click('nav a[href="/ho-so"]');
  await onPage('/ho-so');
  await click('a[href="/cai-dat"]');
  await onPage('/cai-dat');
  await click('a[href="/cai-dat/tai-khoan"]');
  await onPage('/cai-dat/tai-khoan');

  phase = `Kiểm POST ${guestPath} và sự hiện diện của mã khôi phục`;
  const codeSelector = '[data-testid="recovery-code"]';
  const createLabels = ['Tạo tài khoản và mã khôi phục ngay', 'Create account and recovery code now'];
  await waitFor(async () => {
    if (await visible(codeSelector)) return true;
    return !successful.has(guestPath) && await evaluate(checkElement, 'button', createLabels, true);
  });
  await waitFor(() => successful.has(guestPath));
  await waitFor(() => visible(codeSelector));

  phase = 'Chờ lượt đồng bộ khi tạo tài khoản hoàn tất';
  const syncLabels = ['Đồng bộ ngay', 'Sync now'];
  await waitFor(() => successful.has(syncPath));
  await waitFor(() => visible('button:enabled', ...syncLabels));

  phase = `Kiểm POST ${syncPath} sau khi bấm Đồng bộ ngay`;
  successful.delete(syncPath);
  await click('button', ...syncLabels);
  await waitFor(() => successful.has(syncPath));

  phase = 'Mở trang đăng nhập từ Tài khoản';
  await click('button, a', 'Đăng nhập / Tạo tài khoản', 'Sign in / Create account');
  await onPage('/dang-nhap');
  await waitFor(() => visible('form input[autocomplete="current-password"]'));
  await screenshot('02-dang-nhap', '/dang-nhap');

  phase = 'Mở form tạo tài khoản';
  await click('button[aria-pressed="false"]', 'Tạo tài khoản', 'Create account');
  await waitFor(() => visible('form input[autocomplete="new-password"]'));
  await screenshot('03-tao-tai-khoan', '/dang-nhap');
  console.log('Đạt kiểm tra tối thiểu trên Android 35.');
} catch (error) {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, '[REDACTED]')
    .replace(/\b(?:[0-9A-HJKMNP-TV-Z]{4}[- ]){3}[0-9A-HJKMNP-TV-Z]{4}\b|\b[0-9A-HJKMNP-TV-Z]{16}\b/gi, '[REDACTED]');
  console.error(`Thử giả lập thất bại ở bước: ${phase}. ${message}`);
  for (const [path, status] of statuses) console.error(`POST ${path}: ${status || 'chưa nhận phản hồi'}`);
  process.exitCode = 1;
} finally {
  socket?.close();
  if (forwardedPort) {
    try { adb('forward', '--remove', `tcp:${forwardedPort}`); } catch { /* runner sẽ bị thu hồi */ }
  }
  try {
    await gateway?.close();
  } catch {
    console.error('Không đóng được Gateway thử.');
    process.exitCode = 1;
  }
}
