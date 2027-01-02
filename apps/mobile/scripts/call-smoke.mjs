// Linux: node apps/mobile/scripts/call-smoke.mjs
// Cần RUNNER_TEMP, emulator-5554 dành riêng cho test, thiết bị âm thanh ảo và APK debug đã cài.
// Script đăng xuất phiên thử còn lại trên giả lập trước khi đăng nhập tài khoản mới.
// Gateway thử phải đang chạy ở cổng 4030 (Android: http://10.0.2.2:4030), với CHAT_ENABLED=true
// và CORS_ORIGIN chứa http://localhost:3000 (đã có trong mặc định). Script kiểm preflight.
// CORS_ORIGIN thuộc tiến trình Gateway. Nếu cần thêm origin, đặt biến khi khởi động Gateway.
// Script tự chuẩn bị Chromium, build web thật và chạy Vite preview trên localhost:3000.

import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const host = join(root, 'apps', 'host-shell');
const requireFromHost = createRequire(join(host, 'package.json'));
const gateway = 'http://localhost:4030';
const gatewayLocal = 'http://127.0.0.1:4030';
const web = 'http://localhost:3000';
const app = 'vn.edu.uit.becutit.rn';
const hostFilter = ['--filter', '@vietlearning/host-shell'];
const webEnv = {
  ...process.env,
  VITE_GATEWAY_URL: gateway,
  VITE_CHAT_ENABLED: 'true',
  VITE_SENTRY_DSN: '',
};

class SmokeError extends Error {}

function check(condition, message) {
  if (!condition) throw new SmokeError(message);
}

function run(command, args, options = {}) {
  // Lỗi từ subprocess có thể kèm tham số đăng nhập hoặc nội dung log.
  return execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, ...options });
}

function pnpm(...args) {
  try {
    run('pnpm', args, { cwd: root, env: webEnv, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    // Đầu ra build web không chứa bí mật (không có tài khoản ở bước này).
    console.error(`${error.stdout ?? ''}\n${error.stderr ?? ''}`.slice(-4000));
    throw error;
  }
}

function adb(...args) {
  return run('adb', ['-s', 'emulator-5554', ...args]);
}

async function waitFor(probe, reason, timeout = 25_000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await probe();
    if (value) return value;
    await delay(350);
  } while (Date.now() < deadline);
  throw new SmokeError(reason);
}

async function request(method, path, token, body) {
  const response = await fetch(`${gatewayLocal}${path}`, {
    method,
    signal: AbortSignal.timeout(8_000),
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: JSON.stringify(body),
  });
  // Giữ đường dẫn tĩnh trong log, bỏ UUID của lời mời.
  check(response.ok, `${method} ${path.replace(/\/[^/]+\/accept$/, '/:id/accept')} trả HTTP ${response.status}.`);
  if (response.status !== 204) return response.json();
}

async function learner(side) {
  const suffix = randomBytes(6).toString('hex');
  const handle = `smoke.${suffix}`;
  const name = `${side} ${suffix}`;
  const password = `Ct9${randomBytes(16).toString('hex')}`;
  const { accessToken } = await request('POST', '/v1/auth/register', undefined, { username: handle, password });
  check(typeof accessToken === 'string' && accessToken.length > 0, 'Gateway không cấp phiên thử.');
  await request('PUT', '/v1/friends/profile', accessToken, { displayName: name });
  await request('PUT', '/v1/chat/handle', accessToken, { handle });
  return { handle, name, password, accessToken };
}

async function connectLearners(from, to) {
  await request('POST', '/v1/friends/requests', from.accessToken, { handle: to.handle });
  const { requests } = await request('GET', '/v1/friends/requests', to.accessToken);
  check(requests.length === 1 && /^[a-f0-9-]{36}$/i.test(requests[0].id), 'Thiếu lời mời kết bạn thử hợp lệ.');
  await request('POST', `/v1/friends/requests/${requests[0].id}/accept`, to.accessToken);
}

// UIAutomator chỉ dùng trong bộ nhớ. Không xuất cây UI hoặc trường đăng nhập ra artifact.
const dumpPath = '/data/local/tmp/cutit-rn-call-smoke.xml';
function androidNodes() {
  let xml;
  try {
    adb('shell', 'uiautomator', 'dump', dumpPath);
    xml = adb('exec-out', 'cat', dumpPath).toString('utf8');
  } catch {
    return [];
  } finally {
    try { adb('shell', 'rm', '-f', dumpPath); } catch { /* Runner thử sẽ bị thu hồi. */ }
  }
  return Array.from(xml.matchAll(/<node\s[^>]*>/g), ([node]) =>
    Object.fromEntries(Array.from(node.matchAll(/([\w-]+)="([^"]*)"/g), ([, key, value]) => [key, value])));
}

function androidNode(id, label = '', nodes = androidNodes()) {
  const enabled = nodes.filter((node) => node.package === app && node.enabled === 'true');
  return enabled.find((node) => node['resource-id'] === id || node['resource-id'] === `${app}:id/${id}`) ??
    enabled.find((node) => label && (node['content-desc'] === label || node.text === label));
}

async function tapAndroid(id, label, scroll = false) {
  let swipes = 0;
  const node = await waitFor(() => {
    const nodes = androidNodes();
    // Hướng dẫn chiếu sáng hiện lần đầu ở mỗi màn và che thao tác: bỏ qua rồi tìm tiếp.
    const skip = androidNode('tour-skip', '', nodes)?.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)?.slice(1).map(Number);
    if (skip && skip[2] > skip[0] && skip[3] > skip[1]) {
      adb('shell', 'input', 'tap', String((skip[0] + skip[2]) >> 1), String((skip[1] + skip[3]) >> 1));
      return undefined;
    }
    const target = androidNode(id, label, nodes);
    if (!scroll) return target;
    // Mục cần bấm nằm cuối trang Hồ sơ: cuộn tới khi nút nằm trọn phía trên thanh tab.
    // Nút bị cuộn khuất có khung cao 0: chỉ nhận khi khung hợp lệ và nằm trọn trên thanh tab.
    const box = target?.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)?.slice(1).map(Number);
    const tabTop = Number(androidNode('tab-profile', '', nodes)?.bounds?.match(/^\[\d+,(\d+)\]/)?.[1]);
    if (box && box[2] > box[0] && box[3] > box[1] && (!tabTop || box[3] <= tabTop)) return target;
    if (swipes < 8) {
      const size = adb('shell', 'wm', 'size').toString().match(/(\d+)x(\d+)/g)?.at(-1);
      const [width, height] = size?.split('x').map(Number) ?? [];
      if (width && height) {
        adb('shell', 'input', 'swipe', String(width >> 1), String(Math.floor(height * 0.7)),
          String(width >> 1), String(Math.floor(height * 0.35)), '350');
        swipes += 1;
      }
    }
    return undefined;
  }, `Android không tìm thấy điều khiển ${id}.`, scroll ? 90_000 : undefined);
  const bounds = node.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)?.slice(1).map(Number);
  check(bounds && bounds[2] > bounds[0] && bounds[3] > bounds[1], `Điều khiển Android ${id} nằm ngoài màn hình.`);
  const [left, top, right, bottom] = bounds;
  adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
}

async function signInAndroid(account) {
  await tapAndroid('tab-profile', 'Hồ sơ');
  await tapAndroid('debug-qa-open', 'Debug QA', true);
  await tapAndroid('nav-login', 'Đăng nhập', true);
  await waitFor(() => androidNode('login-username') ?? androidNode('login-logout'), 'Android chưa mở màn đăng nhập.');
  if (androidNode('login-logout')) {
    await tapAndroid('login-logout', 'Đăng xuất');
    await waitFor(() => androidNode('login-username'), 'Android chưa đóng phiên thử trước.');
  }
  await tapAndroid('login-username', 'Nhập tên đăng nhập');
  adb('shell', 'input', 'text', account.handle);
  await tapAndroid('login-password', 'Nhập mật khẩu');
  adb('shell', 'input', 'text', account.password);
  if (/\bmInputShown=true\b/.test(adb('shell', 'dumpsys', 'input_method').toString())) {
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  }
  await tapAndroid('login-submit', 'Đăng nhập');
  await waitFor(() => androidNode('login-logout', 'Đăng xuất'), 'Android chưa đăng nhập được tài khoản thử.');
  // Dùng phím Back của Android để về Hồ sơ; công cụ Debug mặc định đóng.
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await tapAndroid('debug-qa-open', 'Debug QA', true);
  await tapAndroid('nav-call', 'Gọi thử', true);
}

async function observeWeb(page) {
  const readySockets = new Set();
  page.on('websocket', (socket) => {
    const url = new URL(socket.url());
    if (url.host !== new URL(gateway).host || url.pathname !== '/ws') return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      try {
        if (JSON.parse(payload).t === 'hello_ok') readySockets.add(socket);
      } catch { /* Chỉ quan sát handshake JSON. */ }
    });
    socket.on('close', () => readySockets.delete(socket));
  });
  await page.addInitScript(() => {
    window.cutitSmokePeers = [];
    window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
      construct(target, args) {
        const peer = Reflect.construct(target, args);
        window.cutitSmokePeers.push(peer);
        return peer;
      },
    });
  });
  return () => [...readySockets].some((socket) => !socket.isClosed());
}

function webAudio(page) {
  return page.evaluate(async () => Promise.all(window.cutitSmokePeers.map(async (peer, index) => {
    const rows = [...(await peer.getStats()).values()];
    return rows.filter((row) => row.type === 'inbound-rtp' && (row.kind ?? row.mediaType) === 'audio')
      .map((row) => [`${index}:${row.id}`, row.bytesReceived]);
  }))).then((peers) => peers.flat());
}

async function audioGrowth(page, pid) {
  const baselines = new Map();
  let webDelta = 0;
  let androidDelta = 0;
  const deadline = Date.now() + 30_000;
  do {
    const samples = await webAudio(page);
    for (const [id, bytes] of samples) {
      if (!Number.isSafeInteger(bytes)) continue;
      if (!baselines.has(id) || bytes < baselines.get(id)) baselines.set(id, bytes);
      webDelta = Math.max(webDelta, bytes - baselines.get(id));
    }
    const logs = adb('logcat', '-d', '-b', 'main', `--pid=${pid}`, '-v', 'raw', 'ReactNativeJS:I', '*:S').toString('utf8');
    const received = Array.from(logs.matchAll(/\bCuTitCall bytesSent=\d+ bytesReceived=(\d+)\b/g), ([, bytes]) => Number(bytes));
    if (received.length >= 2) androidDelta = received.at(-1) - received[0];
    if (webDelta > 0 && androidDelta > 0) return { webDelta, androidDelta };
    await delay(800);
  } while (Date.now() < deadline);
  throw new SmokeError(`RTP nhận chưa tăng ở cả hai phía (web +${webDelta} B, Android +${androidDelta} B).`);
}

async function androidHangupPoint(browser, png) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async (src) => {
      const screenshot = new Image();
      screenshot.src = src;
      await screenshot.decode();
      const { naturalWidth: width, naturalHeight: height } = screenshot;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.drawImage(screenshot, 0, 0);
      const top = Math.floor(height * 0.7);
      const { data } = context.getImageData(0, top, width, height - top);

      const tolerance = 8;
      let matches = 0;
      let left = width;
      let right = -1;
      let firstRow = height;
      let lastRow = -1;
      for (let y = top; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = ((y - top) * width + x) * 4;
          if (Math.abs(data[offset] - 0xd8) > tolerance ||
              Math.abs(data[offset + 1] - 0x45) > tolerance ||
              Math.abs(data[offset + 2] - 0x3b) > tolerance) continue;
          matches += 1;
          left = Math.min(left, x);
          right = Math.max(right, x);
          firstRow = Math.min(firstRow, y);
          lastRow = Math.max(lastRow, y);
        }
      }
      if (matches < width ** 2 * 0.005) return null;
      const boxWidth = right - left + 1;
      const boxHeight = lastRow - firstRow + 1;
      if (Math.max(boxWidth, boxHeight) > 1.25 * Math.min(boxWidth, boxHeight) ||
          matches < boxWidth * boxHeight * 0.5) return null;
      return { x: Math.round((left + right) / 2), y: Math.round((firstRow + lastRow) / 2) };
    }, `data:image/png;base64,${png.toString('base64')}`);
  } finally {
    await page.close();
  }
}

let browser;
let preview;
let buildDir;
let appStarted = false;
let phase = 'Chuẩn bị runner';
try {
  check(process.platform === 'linux' && process.env.RUNNER_TEMP, 'Cần Linux và RUNNER_TEMP.');
  check(adb('shell', 'getprop', 'ro.kernel.qemu').toString().trim() === '1', 'Cần thiết bị emulator-5554.');
  check(adb('shell', 'pm', 'path', app).toString().startsWith('package:'), 'Thiếu APK debug đã cài.');
  const temp = resolve(process.env.RUNNER_TEMP);

  phase = 'Kiểm tra Gateway và CORS';
  const cors = await fetch(`${gatewayLocal}/v1/auth/login`, {
    method: 'OPTIONS',
    signal: AbortSignal.timeout(8_000),
    headers: { origin: web, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,authorization' },
  });
  check(cors.ok && cors.headers.get('access-control-allow-origin') === web,
    `Gateway cổng 4030 phải có ${web} trong CORS_ORIGIN (preflight HTTP ${cors.status}).`);

  phase = 'Chuẩn bị phụ thuộc web';
  try {
    requireFromHost.resolve('@playwright/test');
    requireFromHost.resolve('vite/package.json');
  } catch {
    pnpm('install', '--frozen-lockfile');
  }
  phase = 'Cài Chromium Playwright';
  pnpm(...hostFilter, 'exec', 'playwright', 'install', 'chromium');

  phase = 'Build các gói web';
  pnpm('--filter', '@vietlearning/host-shell^...', '-r', 'run', 'build');
  phase = 'Vite build host-shell';
  // Phải là đường dẫn tương đối nằm trong root của host-shell: plugin CSP của
  // host-shell ghép path.join(config.root, config.build.outDir), nên truyền
  // thư mục tuyệt đối (ngoài project root) sẽ thành đường dẫn sai và ENOENT.
  const buildParent = join(host, 'node_modules', '.cache');
  await mkdir(buildParent, { recursive: true });
  buildDir = await mkdtemp(join(buildParent, 'cutit-rn-web-'));
  const buildRelative = relative(host, buildDir);
  pnpm(...hostFilter, 'exec', 'vite', 'build', '--outDir', buildRelative);

  phase = 'Vite preview trên localhost:3000';
  const vite = join(dirname(requireFromHost.resolve('vite/package.json')), 'bin', 'vite.js');
  preview = spawn(process.execPath, [vite, 'preview', '--host', 'localhost', '--port', '3000', '--strictPort', '--outDir', buildRelative],
    { cwd: host, env: webEnv, stdio: 'ignore' });
  let previewFailed = false;
  preview.on('error', () => { previewFailed = true; });
  await waitFor(async () => {
    check(!previewFailed && preview.exitCode === null, 'Vite preview không mở được cổng 3000.');
    try { return (await fetch(web, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
  }, 'Vite preview không trả trang web.');

  phase = 'Tạo hai tài khoản thử và kết bạn';
  const androidAccount = await learner('Android');
  const webAccount = await learner('Web');
  await connectLearners(androidAccount, webAccount);

  phase = 'Mở Chromium với micro giả';
  const { chromium } = requireFromHost('@playwright/test');
  browser = await chromium.launch({ args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-features=WebRtcHideLocalIpsWithMdns',
  ] });
  const page = await browser.newPage({ baseURL: web, locale: 'vi-VN', permissions: ['microphone'] });
  page.setDefaultTimeout(20_000);
  // Đánh dấu đã xem màn chào và hướng dẫn chiếu sáng từng màn (khớp welcomeFlag.ts).
  // để hộp thoại modal `dialog.learner-spotlight` trên /ban-be, /ho-so không che liên kết mở tin nhắn.
  await page.addInitScript(() => {
    localStorage.setItem('becutit.welcome', '1');
    localStorage.setItem('becutit.learner-tour', '1');
    for (const id of ['luyen-tap-chung', 'hoi-thoai', 'ban-be', 'ho-so', 'on-tap', 'phat-am', 'ghep-cau', 'xung-ho', 'nhap-vai', 'bai-hoc']) {
      localStorage.setItem(`becutit.tour.${id}`, '1');
    }
  });
  const webSocketReady = await observeWeb(page);

  phase = 'Đăng nhập web và mở tin nhắn với Android';
  await page.goto('/dang-nhap');
  await page.getByLabel('Tên đăng nhập').fill(webAccount.handle);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(webAccount.password);
  await page.locator('form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL('**/ho-so');
  await page.goto('/ban-be');
  await page.getByRole('link', { name: `Nhắn tin với ${androidAccount.name}`, exact: true }).click();
  await page.waitForURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
  await page.waitForFunction(() => {
    const resources = performance.getEntriesByType('resource');
    const incoming = resources.find(({ name }) => /\/IncomingCallHost-[^/]+\.js$/.test(name));
    return incoming && resources.some(({ name, startTime }) =>
      name.endsWith('/v1/chat/settings') && startTime >= incoming.responseEnd);
  });
  await waitFor(webSocketReady, 'Web chưa nhận hello_ok từ WebSocket Gateway.');

  phase = 'Mở APK debug và đăng nhập qua UIAutomator';
  adb('shell', 'pm', 'grant', app, 'android.permission.RECORD_AUDIO');
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('shell', 'wm', 'dismiss-keyguard');
  const launch = adb('shell', 'am', 'start', '-S', '-W', '-n', `${app}/.MainActivity`).toString();
  check(launch.includes('Status: ok'), 'Không mở được MainActivity của APK debug.');
  appStarted = true;
  await signInAndroid(androidAccount);
  const pid = adb('shell', 'pidof', app).toString().trim();
  check(/^\d+$/.test(pid), 'Không xác định được PID của app để đọc CuTitCall.');

  phase = 'Gọi thoại từ Android và bắt máy trên web';
  await tapAndroid('call-friend', `Gọi ${webAccount.name}`);
  const invitation = page.getByRole('alertdialog', { name: 'Cuộc gọi đến' });
  await invitation.getByText(androidAccount.name, { exact: true }).waitFor();
  await invitation.getByText('Cuộc gọi thoại đến', { exact: true }).waitFor();
  await invitation.getByRole('button', { name: 'Trả lời' }).click();
  await page.getByRole('button', { name: 'Vào cuộc gọi' }).click();

  phase = 'Đo RTP nhận hai chiều';
  let result;
  let mediaFailure;
  try { result = await audioGrowth(page, pid); } catch (error) { mediaFailure = error; }

  // Hai màn gọi chỉ chứa tài khoản thử. Không chụp màn đăng nhập hay dump logcat.
  phase = 'Chụp ảnh cuộc gọi trên Android và web';
  const screenshots = join(temp, 'cutit-rn-screenshots');
  await mkdir(screenshots, { recursive: true });
  const [androidCapture, webCapture] = await Promise.allSettled([
    (async () => {
      const windows = adb('shell', 'dumpsys', 'window').toString();
      const focus = windows.match(/^\s*mCurrentFocus=([^\r\n]*)/m)?.[1];
      check(focus?.includes(`${app}/`), 'Android đã rời màn gọi.');
      const png = adb('exec-out', 'screencap', '-p');
      check(png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'Ảnh Android không hợp lệ.');
      await writeFile(join(screenshots, 'call-smoke-android.png'), png);
      return png;
    })(),
    page.screenshot({ path: join(screenshots, 'call-smoke-web.png'), timeout: 8_000 }),
  ]);
  if (mediaFailure) {
    phase = 'Đo RTP nhận hai chiều';
    throw mediaFailure;
  }
  if (androidCapture.status === 'rejected' && androidCapture.reason instanceof SmokeError) throw androidCapture.reason;
  check(androidCapture.status === 'fulfilled' && webCapture.status === 'fulfilled', 'Không chụp đủ ảnh cuộc gọi Android và web.');

  // Đồng hồ cập nhật mỗi giây nên UIAutomator không đợi được màn hình ổn định khi đang gọi.
  phase = 'Tìm nút kết thúc cuộc gọi trong ảnh Android';
  const hangup = await androidHangupPoint(browser, androidCapture.value);
  check(hangup, 'Android đã rời màn gọi.');

  phase = 'Kết thúc cuộc gọi trên Android';
  adb('shell', 'input', 'tap', String(hangup.x), String(hangup.y));
  await waitFor(() => {
    const nodes = androidNodes();
    return androidNode('call-status', '', nodes) && !androidNode('call-hangup', '', nodes);
  }, 'Android chưa kết thúc cuộc gọi sau khi bấm nút đỏ.');
  console.log(`PASS — RTP audio nhận tăng Android +${result.androidDelta} B và web +${result.webDelta} B.`);
} catch (error) {
  // In lỗi do script tạo, không in stderr, HTML, SDP, khóa, token hay payload Gateway.
  const reason = error instanceof SmokeError ? error.message : 'Thao tác không hoàn tất hoặc quá thời gian.';
  console.error(`FAIL — ${phase}. ${reason}`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  if (appStarted) {
    try { adb('shell', 'am', 'force-stop', app); } catch { /* Runner thử sẽ bị thu hồi. */ }
  }
  preview?.kill();
  if (buildDir) await rm(buildDir, { recursive: true, force: true }).catch(() => {});
}
