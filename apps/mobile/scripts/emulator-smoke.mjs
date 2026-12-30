import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const appId = 'vn.edu.uit.becutit.rn';
const apk = 'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk';
const dumpPath = '/data/local/tmp/cutit-rn-smoke.xml';
const username = 'smoke' + randomBytes(6).toString('hex');
const password = 'Smoke9' + randomBytes(12).toString('hex');
const serial = process.env.ANDROID_SERIAL || 'emulator-5554';

function adb(...args) {
  try {
    return execFileSync('adb', ['-s', serial, ...args], {
      timeout: args[0] === 'install' ? 120_000 : 15_000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    // Lỗi execFile có thể chứa đối số mật khẩu hoặc nội dung XML.
    throw new Error('ADB thất bại (' + args[0] + ')' +
      (args[0] === 'shell' ? ' khi chạy ' + args[1] : ''));
  }
}

function decodeXml(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return match;
  });
}

function ui({ fresh = false } = {}) {
  // Không đọc cây cũ nếu vừa chuyển màn và uiautomator chưa ghi thành công.
  if (fresh) adb('shell', 'rm', '-f', dumpPath);
  const dump = adb('shell', 'uiautomator', 'dump', dumpPath).toString();
  if (!dump.includes('dumped to:')) throw new Error('Chưa đọc được cây giao diện');
  const xml = adb('exec-out', 'cat', dumpPath).toString();
  if (fresh && (!xml.includes('<hierarchy ') || !xml.includes('</hierarchy>'))) {
    throw new Error('Chưa đọc được cây giao diện');
  }
  return Array.from(xml.matchAll(/<node\s+([^>]+)>/g), ([, attributes]) =>
    Object.fromEntries(Array.from(attributes.matchAll(/([\w-]+)="([^"]*)"/g),
      ([, key, value]) => [key, decodeXml(value)])),
  ).filter(node => node.package === appId);
}

function findId(nodes, id) {
  return nodes.find(node =>
    node['resource-id'] === id || node['resource-id'] === appId + ':id/' + id);
}

async function waitFor(description, read, timeout = 25_000) {
  const deadline = Date.now() + timeout;
  let lastError;
  do {
    try {
      const value = await read();
      if (value) return value;
    } catch (error) {
      lastError = error.message;
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error('Hết thời gian chờ ' + description + (lastError ? ' (' + lastError + ')' : ''));
}

function element(id, matches = () => true) {
  return waitFor(id, async () => {
    const nodes = ui();
    if (!id.startsWith('tour-') && await dismissTour(nodes)) return undefined;
    const node = findId(nodes, id);
    return node && matches(node) && node;
  });
}

function shell(...args) {
  return adb('shell', ...args).toString();
}

async function tap(id, matches = () => true) {
  const node = await element(id, candidate => candidate.enabled !== 'false' && matches(candidate));
  const bounds = node.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
  assert(bounds, 'Thiếu tọa độ cho ' + id);
  const [left, top, right, bottom] = bounds.slice(1).map(Number);
  assert(right > left && bottom > top, 'Phần tử nằm ngoài màn hình ' + id);
  shell('input', 'tap', String(Math.floor((left + right) / 2)), String(Math.floor((top + bottom) / 2)));
  return node;
}

async function hideKeyboard() {
  if (/\bmInputShown=true\b/.test(shell('dumpsys', 'input_method'))) {
    shell('input', 'keyevent', 'KEYCODE_BACK');
    // Chờ bàn phím ẩn hẳn, nếu không cú bấm kế tiếp dễ trúng lúc bố cục còn đang trượt.
    await waitFor('bàn phím ẩn', () => !/\bmInputShown=true\b/.test(shell('dumpsys', 'input_method')));
    await delay(600);
  }
}

async function enterCredentials(stage) {
  const nameField = await tap('login-username');
  if (nameField.text !== username) shell('input', 'text', username);
  const usernameMatches = findId(ui(), 'login-username')?.text === username;
  await tap('login-password');
  const passwordFocused = findId(ui(), 'login-password')?.focused === 'true';
  shell('input', 'text', password);
  // Ẩn bàn phím để nút gửi hiện trọn vẹn. Chỉ ghi boolean, không ghi ô nhập.
  await hideKeyboard();
  console.log('SMOKE_LOGIN ' + stage + ' usernameMatches=' + usernameMatches +
    ' passwordFocused=' + passwordFocused + ' keyboardHidden=' +
    !/\bmInputShown=true\b/.test(shell('dumpsys', 'input_method')));
}

async function loginStage(stage, action, signedIn) {
  console.log('SMOKE_LOGIN ' + stage + ' start');
  try {
    const result = await action();
    console.log('SMOKE_LOGIN ' + stage + ' pass');
    return result;
  } catch (error) {
    try {
      const nodes = ui();
      const status = findId(nodes, 'login-status');
      const submit = findId(nodes, 'login-register') || findId(nodes, 'login-submit');
      console.error('SMOKE_LOGIN ' + stage +
        ' statusPresent=' + Boolean(status) + ' statusMatches=' + Boolean(status && signedIn(status)) +
        ' formPresent=' + Boolean(findId(nodes, 'login-username')) +
        ' submitEnabled=' + Boolean(submit && submit.enabled !== 'false') +
        ' usernameFocused=' + (findId(nodes, 'login-username')?.focused === 'true') +
        ' passwordFocused=' + (findId(nodes, 'login-password')?.focused === 'true'));
    } catch { console.error('SMOKE_LOGIN ' + stage + ' UI diagnostic unavailable'); }
    throw error;
  }
}

function loginStatus(stage, signedIn) {
  return loginStage(stage, () => waitFor(stage, () => {
    const node = findId(ui(), 'login-status');
    return node && signedIn(node) && node;
  }), signedIn);
}

async function home() {
  shell('am', 'force-stop', appId);
  const result = shell('am', 'start', '-W', '-n', appId + '/.MainActivity');
  assert(result.includes('Status: ok'), 'Không mở được MainActivity');
  await finishIntro();
  await element('tab-profile');
  // Lần mở sau có lời nhắc mỗi ngày một lần, nằm đè lên góc dưới của lộ trình.
  const reminder = findId(ui({ fresh: true }), 'bubble-dismiss');
  if (reminder) await tapNode('Đã hiểu', reminder);
}

// Máy mới hiện màn chào, rồi hướng dẫn, rồi bong bóng như web. Màn chào có thể lên sau thanh tab
// một nhịp (chờ đọc cờ và dữ liệu học), nên chỉ coi là xong khi đã qua bong bóng hoặc thanh tab đứng yên.
let introDone = false;
async function finishIntro() {
  if (introDone) return;
  let quiet = 0;
  await waitFor('qua phần giới thiệu lần đầu', async () => {
    const nodes = ui();
    const welcome = findLabel(nodes, 'Học thử, chưa cần tài khoản');
    const skip = findId(nodes, 'learner-tour') && findId(nodes, 'tour-skip');
    const bubble = findId(nodes, 'bubble-dismiss');
    if (welcome || skip) {
      quiet = 0;
      if (SHOTS_ONLY) await capturePng(welcome ? '00-man-chao' : '00-huong-dan-1');
      await tapNode(welcome ? 'học thử' : 'bỏ qua hướng dẫn', welcome || skip);
      return undefined;
    }
    if (bubble) {
      if (SHOTS_ONLY) await capturePng('00-bong-bong');
      await tapNode('Đã hiểu', bubble);
      return true;
    }
    quiet = findId(nodes, 'tab-profile') ? quiet + 1 : 0;
    return quiet >= 4;
  }, 60_000);
  introDone = true;
}

function parseBounds(node) {
  const match = node?.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
  if (!match) return null;
  const [left, top, right, bottom] = match.slice(1).map(Number);
  return { left, top, right, bottom };
}

function viewportSize() {
  const viewport = shell('wm', 'size').trim().match(/(\d+)x(\d+)$/);
  assert(viewport, 'Không đọc được kích thước màn hình');
  return { width: Number(viewport[1]), height: Number(viewport[2]) };
}

function findLabel(nodes, label) {
  const usable = node => {
    const bounds = parseBounds(node);
    return node.enabled !== 'false' && bounds && bounds.right > bounds.left && bounds.bottom > bounds.top;
  };
  return (
    nodes.find(node => usable(node) && node['content-desc'] === label && node.clickable === 'true') ||
    nodes.find(node => usable(node) && node['content-desc'] === label) ||
    nodes.find(node => usable(node) && node.text === label)
  );
}

// ProfileScreen ghép nút "▶" + "Sửa hồ sơ" không có accessibilityLabel riêng,
// nên RN Android gộp content-desc thành "▶ Sửa hồ sơ" hoặc "▶, Sửa hồ sơ".
function findEditProfile(nodes) {
  const label = 'Sửa hồ sơ';
  const usable = node => {
    const bounds = parseBounds(node);
    return node.enabled !== 'false' && bounds && bounds.right > bounds.left && bounds.bottom > bounds.top;
  };
  const strip = value => (value || '').replace(/^[▶▼]\s*,?\s*/, '').trim();
  return (
    findLabel(nodes, label) ||
    nodes.find(node => usable(node) && strip(node['content-desc']) === label && node.clickable === 'true') ||
    nodes.find(node => usable(node) && (strip(node['content-desc']) === label || strip(node.text) === label))
  );
}

function uiSignature(nodes) {
  return nodes.map(node => `${node['resource-id'] || ''}|${node.text || ''}|${node['content-desc'] || ''}|${node.bounds || ''}`).join('\n');
}

async function tapNode(description, node) {
  const bounds = parseBounds(node);
  assert(bounds, 'Thiếu tọa độ cho ' + description);
  assert(bounds.right > bounds.left && bounds.bottom > bounds.top, 'Phần tử nằm ngoài màn hình ' + description);
  shell('input', 'tap', String(Math.floor((bounds.left + bounds.right) / 2)), String(Math.floor((bounds.top + bounds.bottom) / 2)));
  return node;
}

// Dùng nút của hướng dẫn để app tự lưu cờ đã xem trước khi thao tác tiếp.
async function dismissTour(nodes) {
  const skip = findId(nodes, 'tour-skip');
  if (!skip) return false;
  await tapNode('bỏ qua hướng dẫn', skip);
  return true;
}

async function tapLabel(label, timeout = 25_000) {
  const node = await waitFor(label, async () => {
    const nodes = ui();
    if (await dismissTour(nodes)) return undefined;
    return findLabel(nodes, label);
  }, timeout);
  return tapNode(label, node);
}

async function readUiForScroll(read = () => ui({ fresh: true }), pause = delay) {
  // Chỉ đọc lại khi dump chưa thành công trong lúc đổi màn; không lặp thao tác UI.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return read();
    } catch (error) {
      if (error.message !== 'Chưa đọc được cây giao diện' || attempt === 3) throw error;
      await pause(250);
    }
  }
}

async function scrollToMatch(description, find, maxSwipes = 8) {
  const { width, height } = viewportSize();
  const x = String(Math.floor(width / 2));
  let prevSig = '';
  let unchanged = 0;
  for (let attempt = 0; attempt <= maxSwipes; attempt += 1) {
    let nodes = await readUiForScroll();
    if (await dismissTour(nodes)) {
      nodes = await waitFor('đóng hướng dẫn trước khi cuộn', async () => {
        const current = await readUiForScroll();
        return !findId(current, 'tour-skip') && current;
      });
    }
    const node = find(nodes);
    const tabBar = findId(nodes, 'tab-profile');
    const safeBottom = parseBounds(tabBar)?.top ?? height;
    const bounds = parseBounds(node);
    if (
      node &&
      node.enabled !== 'false' &&
      bounds &&
      bounds.right > bounds.left &&
      bounds.bottom > bounds.top &&
      bounds.top >= 0 &&
      bounds.bottom <= safeBottom
    ) {
      return node;
    }
    const sig = uiSignature(nodes);
    if (attempt > 0 && sig === prevSig) {
      unchanged += 1;
      if (unchanged >= 2) break;
    } else {
      unchanged = 0;
    }
    prevSig = sig;
    if (attempt < maxSwipes) {
      const swipeUp = Boolean(node && bounds && bounds.top < 0 && bounds.right > bounds.left);
      shell(
        'input',
        'swipe',
        x,
        String(Math.floor(height * (swipeUp ? 0.32 : 0.78))),
        x,
        String(Math.floor(height * (swipeUp ? 0.78 : 0.32))),
        '350',
      );
      await delay(400);
    }
  }
  throw new Error('Không cuộn tới được ' + description);
}

function scrollToId(id, maxSwipes = 8) {
  return scrollToMatch(id, nodes => findId(nodes, id), maxSwipes);
}

function scrollToLabel(label, maxSwipes = 8) {
  return scrollToMatch(label, nodes => findLabel(nodes, label), maxSwipes);
}

function pressBack() {
  shell('input', 'keyevent', 'KEYCODE_BACK');
}

function hasRecoveryCode(nodes) {
  return nodes.some(node =>
    node.text === 'Mã khôi phục' && !nodes.some(item => item.text === 'Lấy mã khôi phục') ||
    (node.text && /\b(?:[0-9A-HJKMNP-TV-Z]{4}[- ]){3}[0-9A-HJKMNP-TV-Z]{4}\b|\b[0-9A-HJKMNP-TV-Z]{16}\b/i.test(node.text)),
  );
}

async function openSettings(label = 'Cài đặt') {
  await openExperiments();
  await tapLabel(label);
  await element('settings-scroll');
}

async function ensureScreen(scrollId, openFn) {
  try {
    if (findId(ui(), scrollId)) return;
  } catch {
    // Mở lại từ đầu nếu không đọc được cây giao diện.
  }
  await openFn();
}

async function openHelp() {
  await openExperiments();
  const helpRow = await scrollToId('profile-help');
  await tapNode('Trợ giúp & góp ý', helpRow);
  await element('help-scroll');
}

function makeParentOpener(label, scrollId, openFn, maxFailures = 2) {
  let failures = 0;
  let lastError;
  return async () => {
    if (failures >= maxFailures) {
      throw new Error('Bỏ qua mở lại ' + label + ' sau ' + failures + ' lần lỗi (' + lastError + ')');
    }
    try {
      await ensureScreen(scrollId, openFn);
      failures = 0;
      lastError = undefined;
    } catch (error) {
      failures += 1;
      lastError = error.message;
      throw error;
    }
  };
}

async function backIfNotOn(scrollId) {
  try {
    if (!findId(ui(), scrollId)) {
      pressBack();
      await delay(400);
    }
  } catch {
    // Bỏ qua nếu không đọc được cây giao diện sau lỗi.
  }
}

async function captureStep(name, action, { waitMs = 1_500, skipIf } = {}) {
  try {
    await action();
    if (waitMs > 0) await delay(waitMs);
    if (skipIf && skipIf(ui())) {
      console.log('SKIP ảnh ' + name);
      return true;
    }
    await screenshot(name);
    console.log('PASS ảnh ' + name);
    return true;
  } catch (error) {
    process.exitCode = 1;
    console.error('FAIL ảnh ' + name + ' — ' + error.message);
    printFailureLogs();
    printVisibleText();
    try {
      await screenshot('loi-' + name);
    } catch {
      console.error('Không chụp được ảnh lỗi cho ' + name);
    }
    return false;
  }
}

async function openExperiments(targetId, stage = () => {}) {
  stage('home');
  await home();
  stage('profile-tab');
  await tap('tab-profile');
  stage('profile-screen');
  await element('profile-scroll');
  if (targetId) {
    stage('qa-toggle');
    await tapNode('Debug QA', await scrollToId('debug-qa-open'));
    stage('qa-route');
    await scrollToId(targetId);
  }
}

async function openChatMoreMenu(label = 'Thêm tiện ích') {
  await home();
  await tap('tab-cutit');
  await tapLabel(label);
  return element('chat-more-menu');
}

async function tapChatMenuItem(itemLabel) {
  await openChatMoreMenu();
  const node = await waitFor(itemLabel + ' trong chat-more-menu', () => {
    const nodes = ui();
    const bounds = parseBounds(findId(nodes, 'chat-more-menu'));
    if (!bounds) return undefined;
    return findLabel(nodes.filter(candidate => {
      const box = parseBounds(candidate);
      return box &&
        box.left >= bounds.left &&
        box.right <= bounds.right &&
        box.top >= bounds.top &&
        box.bottom <= bounds.bottom;
    }), itemLabel);
  });
  return tapNode(itemLabel, node);
}

async function openPathMore() {
  await home();
  await tapNode('Thêm', await scrollToLabel('Thêm'));
  return waitFor('menu Thêm', () => {
    const nodes = ui();
    return findLabel(nodes, 'Huy hiệu & nhắc học') || findLabel(nodes, 'Thành tích và mục tiêu');
  }, 10_000);
}

// Cùng Gateway PGlite tạm và cổng với call-smoke.mjs. Không đưa body, token hay ID vào log.
async function gatewayRequest(method, path, token, body) {
  const response = await fetch('http://127.0.0.1:4030' + path, {
    method,
    headers: {
      ...(token && { authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  const logPath = path.replace(/[0-9a-f-]{36}/gi, ':id');
  assert(response.ok, method + ' ' + logPath + ' trả HTTP ' + response.status);
  if (response.status !== 204) return response.json();
}

const peerName = 'Mai thử nghiệm';
const groupName = 'Nhóm học thử';
const dmMessage = 'Chào bạn, mình cùng học tiếng Việt nhé!';
const groupMessage = 'Chào cả nhóm, hôm nay mình ôn từ mới.';

async function prepareFriends() {
  assert(accountSessionVerified, 'Cần tài khoản thử từ bước Đăng nhập.');
  const handle = 'mai.' + randomBytes(6).toString('hex');
  const owner = await gatewayRequest('POST', '/v1/auth/login', undefined, { username, password });
  const peer = await gatewayRequest('POST', '/v1/auth/register', undefined, {
    username: handle,
    password: 'Smoke9' + randomBytes(12).toString('hex'),
  });
  await Promise.all([owner, peer].map(async ({ accessToken }, index) => {
    await gatewayRequest('PUT', '/v1/me/age', accessToken, { birthYear: 1995 });
    await gatewayRequest('PUT', '/v1/friends/profile', accessToken, {
      displayName: index === 0 ? 'Người học thử' : peerName,
    });
    await gatewayRequest('PUT', '/v1/chat/handle', accessToken, { handle: index === 0 ? username : handle });
  }));
  await gatewayRequest('POST', '/v1/friends/requests', owner.accessToken, { handle });
  const { requests } = await gatewayRequest('GET', '/v1/friends/requests', peer.accessToken);
  assert(requests.length === 1, 'Thiếu lời mời kết bạn thử.');
  await gatewayRequest('POST', '/v1/friends/requests/' + requests[0].id + '/accept', peer.accessToken);
  return { owner, peer };
}

async function seedConversation(token, data, body) {
  const { id } = await gatewayRequest('POST', '/v1/chat/conversations', token, data);
  await gatewayRequest('POST', '/v1/chat/conversations/' + id + '/messages', token, {
    clientMsgId: randomUUID(), kind: 'text', body,
  });
  return id;
}

async function openFriendsTab() {
  await home();
  await tap('tab-friends');
  await element('friends-scroll');
}

async function openCompeteScreen() {
  await openFriendsTab();
  await tap('friends-compete-btn');
  await element('compete-scroll');
}

function findStudyAnyway(nodes) {
  const inApp = findId(nodes, 'early-lesson-start');
  if (inApp) return inApp;
  // Android AlertDialog có thể hiển thị/đọc nhãn nút theo chữ in hoa.
  return nodes.find(node => {
    const bounds = parseBounds(node);
    return node.class === 'android.widget.Button' &&
      node['resource-id'] === 'android:id/button1' &&
      node.clickable === 'true' && node.enabled !== 'false' &&
      bounds && bounds.right > bounds.left && bounds.bottom > bounds.top &&
      [node.text, node['content-desc']].some(label =>
        label?.normalize('NFC').toLocaleUpperCase('vi-VN') === 'VẪN HỌC');
  });
}

async function openChapterLesson(chapter, lessonTitle) {
  await home();
  const picker = await scrollToMatch('chọn chương', nodes => nodes.find(node =>
    node.clickable === 'true' && /^Chương \d+\/\d+:/.test(node['content-desc'])));
  await tapNode('chọn chương', picker);
  // Bảng chương mở có hiệu ứng: vuốt trước khi nó hiện sẽ kéo trôi các chương đầu, mà vòng cuộn chỉ đi xuống.
  await waitFor('bảng chọn chương', () => ui().some(node => /(?:^|:id\/)home-chapter-/.test(node['resource-id'] || '')), 10_000);
  await tapNode(chapter, await scrollToLabel(chapter));
  if (lessonTitle) {
    await tapNode(lessonTitle, await scrollToLabel(lessonTitle));
    const proceed = await waitFor('mở bài học', () => {
      const nodes = ui();
      if (findId(nodes, 'lesson-close')) return { opened: true };
      const anyway = findStudyAnyway(nodes);
      if (anyway) return { anyway };
    }, 10_000);
    if (proceed.anyway) {
      await tapNode('Vẫn học', proceed.anyway);
    }
  } else {
    await tapNode('bắt đầu bài', await scrollToId('start-first-lesson'));
  }
  await element('lesson-close');
}

async function openInbox() {
  await home();
  await tap('tab-friends');
  await tap('friends-messages-btn');
  await waitFor('hộp thư đã tải', () => findLabel(ui(), 'Làm mới'), 12_000);
}

async function capturePng(name) {
  const directory = join(process.env.RUNNER_TEMP, 'cutit-rn-screenshots');
  const png = adb('exec-out', 'screencap', '-p');
  assert(png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'Ảnh PNG không hợp lệ');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name + '.png'), png);
  return png;
}

// Chỉ dùng ở workflow so màn hình với web (CUTIT_SHOTS=1): bỏ các bài kiểm micro và
// nạp động, chụp thêm phần dưới của màn dài. Smoke chính không đặt biến này.
const SHOTS_ONLY = process.env.CUTIT_SHOTS === '1';
const NO_SCROLL_SHOTS = /^(?:loi-|02-|03-|37-|44-|60-|65-)/;

async function screenshot(name) {
  let previous = await capturePng(name);
  if (!SHOTS_ONLY || NO_SCROLL_SHOTS.test(name)) return;
  const { width, height } = viewportSize();
  const x = String(Math.floor(width / 2));
  const y = fraction => String(Math.floor(height * fraction));
  let pages = 0;
  while (pages < 4) {
    shell('input', 'swipe', x, y(0.74), x, y(0.3), '500');
    await delay(900);
    const next = await capturePng(name + '-c' + (pages + 1));
    if (next.equals(previous)) {
      await rm(join(process.env.RUNNER_TEMP, 'cutit-rn-screenshots', name + '-c' + (pages + 1) + '.png'), { force: true });
      break;
    }
    previous = next;
    pages += 1;
  }
  // Trả màn về đầu để bước sau tìm phần tử như khi không cuộn.
  for (let index = 0; index < pages + 1 && pages > 0; index += 1) {
    shell('input', 'swipe', x, y(0.32), x, y(0.76), '200');
    await delay(250);
  }
  if (pages > 0) await delay(500);
}

function logcat(...filters) {
  return adb('logcat', '-d', '-t', '1500', '-v', 'brief', ...filters).toString();
}

// Ghi chữ đang hiện khi một màn hỏng, để đọc log là biết app kẹt ở đâu mà không cần tải ảnh.
function printVisibleText() {
  try {
    const labels = ui({ fresh: true })
      .map(node => (node['content-desc'] || node.text || '').replace(/\s+/g, ' ').trim().slice(0, 60))
      .filter(Boolean);
    console.error('Đang hiện: ' + [...new Set(labels)].slice(0, 40).join(' | ')
      .replaceAll(password, '[REDACTED]')
      .replaceAll(username, '[REDACTED]'));
  } catch (error) {
    console.error('Không đọc được chữ đang hiện: ' + error.message);
  }
}

function printFailureLogs(loginFailure = false) {
  try {
    const matched = logcat()
      .split(/\r?\n/)
      .filter(line => /^[VDIWEAF]\/(?:ReactNativeJS|ReactNative|ScriptManager|RePack|CuTit[\w.-]*)\s*\(|^[EF]\//.test(line));
    // Lỗi audio HAL lặp lại chỉ được ẩn khi chẩn đoán đăng nhập; không
    // thay đổi log của kiểm thử microphone.
    const relevant = loginFailure ? matched.filter(line => !/^E\/android\.hardware\.audio@7\.1-impl\.ranchu\s*\(/.test(line)) : matched;
    if (loginFailure) console.error('SMOKE_LOGIN audioHALLinesSuppressed=' + (matched.length - relevant.length));
    const logs = relevant
      .slice(-100)
      .join('\n')
      .replaceAll(password, '[REDACTED]')
      .replaceAll(username, '[REDACTED]')
      .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
      .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, '[REDACTED]')
      .replace(/\b(?:[0-9A-HJKMNP-TV-Z]{4}[- ]){3}[0-9A-HJKMNP-TV-Z]{4}\b|\b[0-9A-HJKMNP-TV-Z]{16}\b/gi, '[REDACTED]');
    console.error(logs || 'Không có dòng logcat khớp bộ lọc.');
  } catch {
    console.error('Không đọc được logcat.');
  }
}

async function printSafeAuthTrace() {
  try {
    const lines = await readFile(join(process.env.RUNNER_TEMP, 'cutit-rn-gateway.log'), 'utf8');
    for (const line of lines.split(/\r?\n/)) {
      if (/^SMOKE_AUTH (guest|register|login|refresh|recover|logout|identities) (received|result [1-5][0-9]{2})$/.test(line))
        console.error(line);
    }
  } catch { console.error('SMOKE_AUTH trace unavailable'); }
}

async function recordMicrophone(saveScreenshot, stage = () => {}) {
  stage('permission');
  shell('pm', 'grant', appId, 'android.permission.RECORD_AUDIO');
  await openExperiments('nav-record', stage);
  stage('nav-record-tap');
  await tap('nav-record');
  // Bắt đầu lượt ghi mới với logcat sạch. Không được dùng PCM của preflight/lượt trước.
  stage('clear-log');
  adb('logcat', '-c');
  stage('toggle-start');
  await tap('record-toggle');
  const stop = node => node['content-desc'] === 'Dừng ghi âm';
  stage('recording-state');
  await element('record-toggle', stop);
  await delay(3_000);
  stage('toggle-stop');
  await tap('record-toggle', stop);
  stage('result');
  await element('record-result');
  if (saveScreenshot) await screenshot('05-ghi-am');
  stage('metrics');
  const recording = await waitFor('log CuTitRecord', () =>
    Array.from(logcat('CuTitRecord:I', '*:S').matchAll(
      /sampleRate=(\d+) channels=(\d+) bits(?:PerSample)?=(\d+) durationMs=([\d.]+) bytes=(\d+) rms=([0-9.Ee+-]+)/g,
    )).at(-1));
  const [, rate, channels, bits, duration, bytes, rmsText] = recording;
  const rms = Number(rmsText);
  assert(Number.isFinite(rms) && rms >= 0, 'RMS không hợp lệ');
  console.log('CuTitRecord: sampleRate=' + rate + ' channels=' + channels +
    ' bits=' + bits + ' durationMs=' + duration + ' rms=' + rms);
  if (rms < 0.001) console.log('Bản ghi gần như im lặng.');
  assert(rate === '16000' && channels === '1' && bits === '16', 'Sai định dạng PCM');
  assert(Number(duration) >= 3_000 && Number(bytes) > 44, 'Bản ghi thiếu dữ liệu hoặc ngắn hơn 3 giây');
  return rms;
}

function assertMicrophoneSignal(rms) {
  assert(rms >= 0.001, 'Bản ghi im lặng: micro ảo không đưa được âm vào app (rms=' + rms + ')');
}

function ranchuReadFailures(logs) {
  return logs.split(/\r?\n/).filter(line =>
    /^E\/android\.hardware\.audio@7\.1-impl\.ranchu\s*\(\s*\d+\): pcmRead:\d+ failure: -[1-9]\d*$/.test(line),
  ).length;
}

function preflightUiEvidence(nodes) {
  const knownIds = ['tab-learn', 'tab-profile', 'profile-scroll', 'debug-qa-open',
    'nav-record', 'record-toggle', 'record-result', 'bubble-dismiss'];
  const flags = knownIds.map(id => [id, Boolean(findId(nodes, id))]);
  const auth = ['login-username', 'login-password', 'login-register', 'login-submit', 'login-status']
    .some(id => Boolean(findId(nodes, id))) ||
    nodes.some(node => node.password === 'true' || node.class === 'android.widget.EditText') ||
    hasRecoveryCode(nodes);
  const recordError = nodes.some(node =>
    ['Ghi âm thất bại', 'Recording failed'].includes(node.text));
  return { flags, auth, recordError, safeScreenshot: !auth && flags.some(([, present]) => present) };
}

async function printPreflightFailureEvidence() {
  // AVD mới, chỉ app fixture chưa từng nhập tài khoản. Chỉ in boolean và số lỗi HAL.
  try {
    const evidence = preflightUiEvidence(ui({ fresh: true }));
    console.error('SMOKE_MIC_PREFLIGHT UI ' + evidence.flags.map(([id, present]) =>
      id + '=' + present).join(' ') + ' recordError=' + evidence.recordError + ' authFields=' + evidence.auth);
    if (evidence.safeScreenshot) {
      const attempt = process.env.CUTIT_MIC_PREFLIGHT_ATTEMPT === '2' ? '2' : '1';
      await screenshot('preflight-mic-' + attempt + '-failure');
    }
  } catch { console.error('SMOKE_MIC_PREFLIGHT UI unavailable'); }
  try {
    const failures = ranchuReadFailures(adb('logcat', '-d', '-v', 'brief',
      'android.hardware.audio@7.1-impl.ranchu:E', '*:S').toString());
    console.error('SMOKE_MIC_PREFLIGHT failureRanchuReadFailures=' + failures);
  } catch { console.error('SMOKE_MIC_PREFLIGHT HAL trace unavailable'); }
}

async function microphonePreflight() {
  // Chỉ dùng trên máy ảo CI mới được tạo cho workflow này; không đụng AVD local/thiết bị thật.
  assert(process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux' &&
    process.env.RUNNER_TEMP && process.env.ANDROID_AVD_HOME === join(process.env.RUNNER_TEMP, 'cutit-rn-avd') &&
    serial === 'emulator-5554' && adb('emu', 'avd', 'name').toString().split(/\r?\n/)[0].trim() === 'cutit-rn-smoke',
  'Mic preflight chỉ hỗ trợ AVD CI cutit-rn-smoke');
  assert(shell('getprop', 'ro.kernel.qemu').trim() === '1' &&
    shell('getprop', 'ro.build.version.sdk').trim() === '35', 'Cần giả lập Android 35');
  let exitCode = 1;
  let installed = false;
  let stage = 'install';
  try {
    adb('install', apk);
    installed = true;
    stage = 'wake';
    shell('input', 'keyevent', 'KEYCODE_WAKEUP');
    shell('wm', 'dismiss-keyguard');
    stage = 'record-init';
    adb('logcat', '-c');
    const rms = await recordMicrophone(false, name => {
      stage = 'record-' + name;
      console.log('SMOKE_MIC_PREFLIGHT stage=' + stage);
    });
    if (rms < 0.001) {
      // Chỉ phân loại lỗi hạ tầng nếu PCM thật đúng format/thời lượng nhưng im
      // lặng và chính audio HAL của emulator báo lỗi đọc PCM trong lượt này.
      const failures = ranchuReadFailures(adb('logcat', '-d', '-v', 'brief',
        'android.hardware.audio@7.1-impl.ranchu:E', '*:S').toString());
      console.log('SMOKE_MIC_PREFLIGHT ranchuReadFailures=' + failures);
      if (failures > 0) {
        console.error('SMOKE_MIC_PREFLIGHT HAL_UNHEALTHY');
        exitCode = 42;
      } else {
        assertMicrophoneSignal(rms);
      }
    } else {
      assertMicrophoneSignal(rms);
      exitCode = 0;
    }
  } catch {
    console.error('SMOKE_MIC_PREFLIGHT FAIL stage=' + stage);
    // Lỗi UI/record không phải HAL đã xác nhận. Chỉ có thể tiếp tục lấy bằng chứng
    // smoke chính nếu dọn sạch app fixture thành công; cuối job vẫn bắt buộc đỏ.
    if (installed && stage.startsWith('record-')) exitCode = 43;
  } finally {
    if (installed && stage.startsWith('record-') && exitCode !== 0) {
      await printPreflightFailureEvidence();
    }
    if (installed) {
      try {
        shell('am', 'force-stop', appId);
        assert(shell('pm', 'clear', appId).trim() === 'Success');
        introDone = false;
        assert(adb('uninstall', appId).toString().trim() === 'Success');
        shell('rm', '-f', dumpPath);
        // Đã ghi số liệu preflight ra stdout; xóa log thiết bị trước smoke chính.
        if (exitCode === 0 || exitCode === 43) adb('logcat', '-c');
      } catch {
        console.error('SMOKE_MIC_PREFLIGHT FAIL stage=cleanup');
        exitCode = 1;
      }
    }
  }
  if (exitCode === 0) console.log('SMOKE_MIC_PREFLIGHT PASS');
  if (exitCode === 43) console.error('SMOKE_MIC_PREFLIGHT FAILED_WITH_CLEAN_APP');
  return exitCode;
}

if (process.argv.includes('--preflight-mic')) {
  const exitCode = await microphonePreflight();
  // Đợi các dòng chẩn đoán cố định được ghi ra trước khi kết thúc chế độ preflight.
  await Promise.all([process.stdout, process.stderr].map(stream =>
    new Promise(resolve => stream.write('', resolve))));
  process.exit(exitCode);
}

assert(process.env.RUNNER_TEMP && (
  (process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux') ||
  (process.env.CUTIT_LOCAL_SMOKE === '1' &&
    adb('emu', 'avd', 'name').toString().split(/\s+/)[0] === 'BeCuTit_Pixel_API35')
), 'Cần AVD CI hoặc BeCuTit_Pixel_API35 với CUTIT_LOCAL_SMOKE=1');
assert(shell('getprop', 'ro.kernel.qemu').trim() === '1' &&
  shell('getprop', 'ro.build.version.sdk').trim() === '35', 'Cần giả lập Android 35');

const autofillService = shell('settings', 'get', 'secure', 'autofill_service').trim();
const hasAutofillService = autofillService !== '' && autofillService !== 'null';
let accountSessionVerified = false;

const checks = [
  ['Màn chính', async () => {
    adb('install', apk);
    // Hộp thoại lưu mật khẩu của hệ thống che cây giao diện sau khi đăng ký.
    if (hasAutofillService) shell('settings', 'delete', 'secure', 'autofill_service');
    shell('input', 'keyevent', 'KEYCODE_WAKEUP');
    shell('wm', 'dismiss-keyguard');
    shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
    await home();
    await screenshot('01-trang-chu');
    for (const [tab, name] of [['tab-practice', '06-luyen-tap'], ['tab-profile', '07-ho-so'], ['tab-cutit', '08-cu-tit'], ['tab-friends', '09-ban-be']]) {
      await tap(tab);
      await delay(1_500);
      await element(tab);
      await screenshot(name);
    }
  }],
  ['Đăng nhập', async () => {
    await openExperiments('nav-login');
    await tap('nav-login');
    const signedIn = node => node.text === 'Đã đăng nhập · Tài khoản';
    await element('login-username');
    await screenshot('02-form-dang-nhap');
    await tap('tab-register');
    await loginStage('register-submit', async () => {
      await enterCredentials('register-submit');
      await tap('login-register');
    }, signedIn);
    await loginStatus('register-status', signedIn);
    await loginStage('logout-form', async () => {
      await tap('login-logout');
      await element('login-username');
    }, signedIn);
    await loginStage('login-submit', async () => {
      await enterCredentials('login-submit');
      await tap('login-submit');
    }, signedIn);
    await loginStatus('login-status', signedIn);
    await openExperiments('nav-login');
    await tap('nav-login');
    await loginStatus('reopen-status', signedIn);
    const nodes = await loginStage('session-check', async () => {
      await tap('login-check');
      return waitFor('phiên hợp lệ', () => {
        const current = ui();
        return current.some(node => node.text === 'Phiên đăng nhập hợp lệ.') && current;
      });
    }, signedIn);
    accountSessionVerified = true;
    // Form ở trên được chụp khi trống. Chỉ chụp trạng thái phiên nếu không hiện mã khôi phục.
    if (!nodes.some(node => node.text === 'Mã khôi phục')) {
      await screenshot('03-phien-hop-le');
    }
  }],
  ['Bài tập nạp động', async () => {
    await openExperiments('nav-remote');
    await tap('nav-remote');
    await element('remote-title');
    await waitFor('log CuTitRemote nạp bài tập', () =>
      logcat('ReactNativeJS:V', 'CuTitRemote:V', '*:S')
        .includes('[CuTitRemote] exercise/Exercise loaded'));
    console.log('CuTitRemote: exercise/Exercise loaded');
    await tap('remote-option-0');
    if (!findId(ui(), 'remote-result')) {
      const viewport = shell('wm', 'size').trim().match(/(\d+)x(\d+)$/);
      assert(viewport, 'Không đọc được kích thước màn hình');
      const width = Number(viewport[1]);
      const height = Number(viewport[2]);
      const x = String(Math.floor(width / 2));
      shell('input', 'swipe', x, String(Math.floor(height * 0.8)),
        x, String(Math.floor(height * 0.4)), '350');
    }
    await element('remote-result');
    await screenshot('04-bai-tap');
  }],
  ['Ghi âm', async () => {
    assertMicrophoneSignal(await recordMicrophone(true));
  }],
  ['Màn con', async () => {
    // Chụp các màn con để so với web; bấm theo testID hoặc nhãn trợ năng có thật.
    // Mỗi màn bắt lỗi riêng để một màn hỏng không chặn các màn/bước khác.
    const openSettingsGroup = makeParentOpener('Cài đặt', 'settings-scroll', openSettings);
    const openHelpGroup = makeParentOpener('Trợ giúp & góp ý', 'help-scroll', openHelp);

    await captureStep('10-bai-hoc', async () => {
      await home();
      await tap('start-first-lesson');
    }, { waitMs: 2_000 });
    await captureStep('11-on-tap', async () => {
      await home();
      await tap('tab-practice');
      await tap('practice-review-cta');
    });
    for (const [card, name] of [['luyen-tap', '12-luyen-cau'], ['ghep-cau', '13-ghep-cau'], ['phat-am', '15-phat-am'],
      ['phong-thanh', '16-phong-thanh'], ['phuong-ngu', '17-phuong-ngu'], ['xung-ho', '18-xung-ho'], ['van-hoa', '19-van-hoa']]) {
      await captureStep(name, async () => {
        await home();
        await tap('tab-practice');
        const node = await scrollToId('practice-card-' + card);
        await tapNode('practice-card-' + card, node);
      });
    }
    await captureStep('14-cai-dat', openSettingsGroup);

    // Trang con Cài đặt (20-28)
    const settingsRows = [
      ['giao-dien', '20-cai-dat-giao-dien'],
      ['ngon-ngu', '21-cai-dat-ngon-ngu'],
      ['hoc', '22-cai-dat-hoc'],
      ['am-thanh', '23-cai-dat-am-thanh'],
      ['chuyen-dong', '24-cai-dat-chuyen-dong'],
      ['quyen-rieng-tu', '25-cai-dat-quyen-rieng-tu'],
      ['tai-khoan', '26-cai-dat-tai-khoan'],
    ];
    for (const [rowKey, name] of settingsRows) {
      const rowOk = await captureStep(name, async () => {
        await openSettingsGroup();
        const node = await scrollToId('settings-row-' + rowKey);
        await tapNode('settings-row-' + rowKey, node);
      }, rowKey === 'tai-khoan' ? { skipIf: hasRecoveryCode } : undefined);
      if (rowKey === 'quyen-rieng-tu') {
        const subOk = await captureStep('27-quyen-rieng-tu', async () => {
          if (!rowOk) {
            await openSettingsGroup();
            const row = await scrollToId('settings-row-quyen-rieng-tu');
            await tapNode('settings-row-quyen-rieng-tu', row);
          }
          const btn = await scrollToLabel('Đọc chính sách quyền riêng tư');
          await tapNode('Đọc chính sách quyền riêng tư', btn);
          await waitFor('màn Chính sách quyền riêng tư', () =>
            ui().some(node => node.text === 'Chính sách quyền riêng tư'), 10_000);
        });
        if (subOk) {
          pressBack();
          await delay(400);
        }
      } else if (rowKey === 'tai-khoan') {
        const subOk = await captureStep('28-xoa-tai-khoan', async () => {
          if (!rowOk) {
            await openSettingsGroup();
            const row = await scrollToId('settings-row-tai-khoan');
            await tapNode('settings-row-tai-khoan', row);
          }
          const btn = await scrollToLabel('Xóa tài khoản và dữ liệu…');
          await tapNode('Xóa tài khoản và dữ liệu…', btn);
          await waitFor('màn Xóa tài khoản và dữ liệu', () =>
            ui().some(node => node.text === 'Xóa tài khoản và dữ liệu'), 10_000);
        });
        if (subOk) {
          pressBack();
          await delay(400);
        }
      }
      if (rowOk) await backIfNotOn('settings-scroll');
    }

    // Trợ giúp, hướng dẫn, Góp ý, tình trạng dịch vụ, điều khoản (29-34)
    await captureStep('29-tro-giup', openHelpGroup);
    for (const [rowId, name] of [
      ['help-row-guide', '30-huong-dan'],
      ['help-row-feedback', '31-gop-y'],
      ['help-row-status', '33-tinh-trang'],
      ['help-row-terms', '34-dieu-khoan'],
    ]) {
      const rowOk = await captureStep(name, async () => {
        await openHelpGroup();
        const node = await scrollToId(rowId);
        await tapNode(rowId, node);
      });
      if (rowId === 'help-row-feedback') {
        const subOk = await captureStep('32-gop-y-cua-toi', async () => {
          if (!rowOk) {
            await openHelpGroup();
            const row = await scrollToId('help-row-feedback');
            await tapNode('help-row-feedback', row);
          }
          const btn = await scrollToLabel('Góp ý của tôi');
          await tapNode('Góp ý của tôi', btn);
          await waitFor('màn Góp ý của tôi', () =>
            ui().some(node => node.text === 'Góp ý của tôi'), 10_000);
        });
        if (subOk) {
          pressBack();
          await delay(400);
        }
      }
      if (rowOk) await backIfNotOn('help-scroll');
    }

    // Hồ sơ: hướng dẫn/xếp lớp, ảnh đại diện, tên hiển thị, tiến độ (35-38)
    const startOk = await captureStep('35-bat-dau', async () => {
      await ensureScreen('profile-scroll', openExperiments);
      await tap('tab-study-progress');
      await element('progress-scroll');
      await tapNode('Làm quen & xếp lớp', await scrollToId('progress-placement'));
    });
    if (startOk) {
      await backIfNotOn('progress-scroll');
      await backIfNotOn('profile-scroll');
    }

    const avatarOk = await captureStep('36-nhan-vat', async () => {
      await ensureScreen('profile-scroll', openExperiments);
      if (!findLabel(ui(), 'Tạo nhân vật')) {
        const edit = await scrollToMatch('Sửa hồ sơ', findEditProfile);
        await tapNode('Sửa hồ sơ', edit);
      }
      const node = await scrollToLabel('Tạo nhân vật');
      await tapNode('Tạo nhân vật', node);
    });
    if (avatarOk) await backIfNotOn('profile-scroll');

    const displayNameOk = await captureStep('37-ten-hien-thi', async () => {
      await ensureScreen('profile-scroll', openExperiments);
      if (!findLabel(ui(), 'Tên hiển thị')) {
        const edit = await scrollToMatch('Sửa hồ sơ', findEditProfile);
        await tapNode('Sửa hồ sơ', edit);
      }
      const node = await scrollToLabel('Tên hiển thị');
      await tapNode('Tên hiển thị', node);
    });
    if (displayNameOk) await backIfNotOn('profile-scroll');

    await captureStep('38-tien-do', async () => {
      await ensureScreen('profile-scroll', openExperiments);
      const node = await scrollToLabel('Tiến độ học');
      await tapNode('Tiến độ học', node);
      await element('progress-scroll');
    });

    // Vượt cấp (39)
    await captureStep('39-vuot-cap', async () => {
      await home();
      const node = await scrollToLabel('Vượt cấp');
      await tapNode('Vượt cấp', node);
    });

    // Bạn bè: tìm bạn / đặt tên kết bạn một màn (PR 601), mã mời (40-41)
    const findFriendOk = await captureStep('40-tim-ban', async () => {
      await home();
      await tap('tab-friends');
      const node = await scrollToId('friends-find-btn');
      await tapNode('friends-find-btn', node);
      await element('friend-display-name');
      await element('friend-handle-input');
    });
    await captureStep('41-ma-moi', async () => {
      assert(accountSessionVerified, 'Cần phiên tài khoản từ bước Đăng nhập để mở Nhập mã mời.');
      if (!findFriendOk) {
        await home();
        await tap('tab-friends');
        const node = await scrollToId('friends-find-btn');
        await tapNode('friends-find-btn', node);
      }
      if (findId(ui(), 'friend-display-name')) {
        await tap('friend-display-name');
        shell('input', 'text', 'Hoc%sthanh');
        await hideKeyboard();
        const handleField = await element('friend-handle-input');
        if (!handleField.text || handleField.text.length < 3) {
          await tap('friend-handle-input');
          shell('input', 'text', 'hoc.thanh.' + randomBytes(2).toString('hex'));
          await hideKeyboard();
        }
        await tap('friend-handle-save');
        await element('find-friend-input');
      }
      await openFriendsTab();
      const enterCode = await scrollToId('friend-enter-code');
      await tapNode('Nhập mã mời', enterCode);
      await scrollToId('friend-code-input');
    });

    // Cu Tít: nhập vai, phiên nhập vai, gọi thoại Cu Tít (42-44)
    const openRoleplay = async () => {
      await tapChatMenuItem('Nhập vai');
      await element('roleplay-scroll');
    };
    await captureStep('42-nhap-vai', openRoleplay);
    await captureStep('43-nhap-vai-phien', async () => {
      await ensureScreen('roleplay-scroll', openRoleplay);
      const scenario = await scrollToId('roleplay-scenario-sc1');
      await tapNode('roleplay-scenario-sc1', scenario);
    });
    await captureStep('44-goi-cu-tit', async () => {
      await home();
      await tap('tab-cutit');
      await tapLabel('Gọi thường');
      await element('ai-consent-ok');
    });
    await captureStep('44b-goi-man-cho', async () => {
      await tap('ai-consent-ok');
      await element('call-start-btn');
    });
    await captureStep('44c-dang-goi-go-chu', async () => {
      await tap('call-type-instead-btn');
      await element('call-hangup-btn');
      await hideKeyboard();
    });
    await captureStep('44d-goi-tong-ket', async () => {
      await tap('call-hangup-btn');
      await element('call-summary');
    });
  }],
  ...(SHOTS_ONLY ? [['Đi hết một bài học', async () => {
    // Bài đầu tiên, từ thẻ dạy tới màn tổng kết, chọn đáp án đầu mỗi câu để thấy cả đúng lẫn sai.
    await openChapterLesson('Nguyên âm · Bản phát hành thử');
    let speakingOff = false;
    for (let step = 1; step <= 40; step += 1) {
      const label = '7' + String(step).padStart(2, '0') + '-bai-buoc';
      const nodes = await waitFor('bước bài học ' + step, () => {
        const current = ui();
        return (findId(current, 'lesson-summary') || findId(current, 'lesson-close') ||
          findLabel(current, 'Để sau')) && current;
      }, 12_000);
      await capturePng(label);
      if (findId(nodes, 'lesson-summary')) { await screenshot('780-bai-tong-ket'); return; }
      const later = findLabel(nodes, 'Làm nốt ngay');
      if (later) {
        // Máy ảo không đọc được câu nói: tắt Bài nói như web-shots để đi tới màn tổng kết.
        if (speakingOff) { await tapNode('Làm nốt ngay', later); await delay(800); continue; }
        speakingOff = true;
        await screenshot('779-bai-con-cau');
        await openSettings();
        await tapNode('Cài đặt học', await scrollToId('settings-row-hoc'));
        await tapNode('Bài nói', await scrollToId('setting-speaking'));
        await delay(500);
        await home();
        await tapNode('học tiếp bài dở', await scrollToId('start-first-lesson'));
        continue;
      }
      const teach = findId(nodes, 'lesson-teach-continue');
      if (teach) { await tapNode('Tiếp tục', await scrollToId('lesson-teach-continue')); await delay(500); continue; }
      const choice = findId(nodes, 'lesson-choice-0');
      if (choice) {
        await tapNode('đáp án đầu', await scrollToId('lesson-choice-0'));
        await delay(900);
        await capturePng(label + '-tra-loi');
        await tapNode('Tiếp', await scrollToId('lesson-next'));
        await delay(600);
        continue;
      }
      const skip = nodes.find(node => /Không (?:nghe|nói) được lúc này/.test(node.text + node['content-desc']));
      if (skip) { await tapNode('bỏ qua', skip); await delay(600); continue; }
      const { width, height } = viewportSize();
      shell('input', 'swipe', String(width / 2), String(Math.floor(height * 0.75)), String(width / 2), String(Math.floor(height * 0.35)), '300');
      await delay(500);
    }
    throw new Error('Bài học chưa kết thúc sau 40 bước');
  }]] : []),
  ['Ảnh so sánh bổ sung', async () => {
    await captureStep('45-hoc-them', openPathMore);
    await captureStep('46-muc-tieu-nhac-hoc', async () => {
      await tapNode('Huy hiệu & nhắc học', await openPathMore());
      await tapNode('Mục tiêu & nhắc học', await scrollToLabel('Mục tiêu & nhắc học'));
      await scrollToMatch('mục nhắc học', nodes =>
        findLabel(nodes, 'Nhắc học mỗi ngày') || findLabel(nodes, 'Nhắc học'));
    });
    await captureStep('47-camera-tu-vung', async () => {
      await tapChatMenuItem('Học từ trong ảnh');
      await waitFor('Camera từ vựng', () => findLabel(ui(), 'Camera từ vựng'), 10_000);
    });
    await captureStep('68-chon-chuong', async () => {
      await home();
      await tapNode('chọn chương', await scrollToMatch('chọn chương', nodes => nodes.find(node =>
        node.clickable === 'true' && /^Chương \d+\/\d+:/.test(node['content-desc']))));
      await waitFor('bảng chọn chương', () => ui().some(node => /(?:^|:id\/)home-chapter-/.test(node['resource-id'] || '')), 10_000);
    });
    await captureStep('69-lich-su-chat', async () => {
      await home();
      await tap('tab-cutit');
      await tapNode('lịch sử trò chuyện', await waitFor('nút lịch sử', () =>
        ui().find(node => node.clickable === 'true' && /lịch sử/i.test(node['content-desc']))));
    });
    await captureStep('48-xoa-tai-khoan-huong-dan', async () => {
      await openSettings();
      await tapNode('Tài khoản', await scrollToId('settings-row-tai-khoan'));
      await tapNode('Xóa tài khoản và dữ liệu', await scrollToLabel('Xóa tài khoản và dữ liệu…'));
      await tapNode('Cách xóa trong ứng dụng', await scrollToLabel('Cách xóa trong ứng dụng'));
      await waitFor('trang hướng dẫn xóa tài khoản', () => findLabel(ui(), 'Xóa tài khoản'), 10_000);
    });
    // Lượt chụp đã đi hết bài đầu ở bước trên (ảnh 701 đến 717).
    if (!SHOTS_ONLY) await captureStep('49-bai-hoc-cau-dau', async () => {
      await home();
      await tap('start-first-lesson');
      await element('lesson-close');
      if (findId(ui(), 'lesson-teach-continue')) {
        await tapNode('qua thẻ dạy chữ', await scrollToId('lesson-teach-continue'));
      }
      await element('lesson-choice-0');
    });
    await captureStep('50-on-tap-co-the', async () => {
      await home();
      await tap('tab-practice');
      await tapNode('Phương ngữ', await scrollToId('practice-card-phuong-ngu'));
      await element('dialect-scroll');
      const save = await scrollToMatch('nút lưu từ phương ngữ', nodes => nodes.find(node =>
        /(?:^|:id\/)dialect-save-/.test(node['resource-id']) && node.enabled !== 'false'));
      await tapNode('lưu từ phương ngữ', save);
      await waitFor('thẻ đã lưu', () => ui().some(node =>
        node['resource-id'] === save['resource-id'] && node.enabled === 'false'), 10_000);
      pressBack();
      await tap('practice-review-cta');
      await element('review-scroll');
      const start = await scrollToMatch('nút bắt đầu ôn thẻ', nodes => {
        const text = nodes.find(node => /^Ôn \d+ thẻ →$/.test(node.text))?.text;
        return text && findLabel(nodes, text);
      });
      await tapNode('bắt đầu ôn thẻ', start);
      await waitFor('thẻ ôn tập', () => findLabel(ui(), 'Lật thẻ'), 10_000);
    });

    // Khởi tạo chung quan hệ bạn bè. Hai cuộc trò chuyện có kết quả riêng.
    const friends = prepareFriends();
    const fixtures = await Promise.allSettled([
      friends.then(async ({ owner }) => {
        const { friends: list } = await gatewayRequest('GET', '/v1/friends', owner.accessToken);
        const peer = list.find(friend => friend.displayName === peerName);
        assert(peer, 'Thiếu bạn thử để tạo chat riêng.');
        await seedConversation(owner.accessToken, { peerFriendshipId: peer.id }, dmMessage);
      }),
      friends.then(({ owner, peer }) =>
        seedConversation(owner.accessToken, { title: groupName, memberIds: [peer.userId] }, groupMessage)),
    ]);
    await captureStep('51-hop-thu', openInbox);
    for (const [index, name, title, message] of [
      [0, '52-chat-ban-be', peerName, dmMessage],
      [1, '53-chat-nhom', groupName, groupMessage],
    ]) {
      await captureStep(name, async () => {
        const fixture = fixtures[index];
        if (fixture.status === 'rejected') throw fixture.reason;
        await openInbox();
        await tapLabel(title);
        await waitFor('nội dung hội thoại thử', () => findLabel(ui(), message), 12_000);
      });
    }

    // Thông tin nhóm kiểu Messenger: màn chính rồi từng bảng từ dưới lên.
    const openGroupInfo = async () => {
      const group = fixtures[1];
      if (group.status === 'rejected') throw group.reason;
      await openInbox();
      await tapLabel(groupName);
      await tap('chat-group-info');
      await element('group-info-screen');
      await waitFor('danh sách thành viên', () => findLabel(ui(), peerName), 12_000);
    };
    await captureStep('54-thong-tin-nhom', openGroupInfo);
    await captureStep('55-nhom-thanh-vien', async () => {
      await openGroupInfo();
      const row = await scrollToMatch('hàng thành viên bấm được', nodes => nodes.find(node =>
        /(?:^|:id\/)group-member-(?!list)/.test(node['resource-id']) && node.clickable === 'true'));
      await tapNode('mở bảng thành viên', row);
      await element('group-sheet-member');
    });
    for (const [name, action, sheet] of [
      ['56-nhom-bao-cao', 'group-action-report', 'group-sheet-report'],
      ['57-nhom-roi', 'group-action-leave', 'group-sheet-leave'],
    ]) {
      await captureStep(name, async () => {
        await openGroupInfo();
        await tapNode(action, await scrollToId(action));
        await element(sheet);
      });
    }

    await captureStep('60-to-chu', async () => {
      await openChapterLesson('Dấu thanh', 'Tập tô dấu thanh');
      await element('trace-board');
      await tapNode('xem nét mẫu', await scrollToId('trace-replay'));
      await element('trace-board');
    });
    await captureStep('61-thi-dua-ban-be', async () => {
      const { owner, peer } = await friends;
      const { friends: list } = await gatewayRequest('GET', '/v1/friends', owner.accessToken);
      const friend = list.find(entry => entry.displayName === peerName);
      assert(friend, 'Thiếu bạn thử để tạo vòng thi đua');
      await gatewayRequest('POST', '/v1/friend-challenges/' + friend.id, peer.accessToken, { action: 'invite' });
      await openCompeteScreen();
      await tapNode('nhận lời thi đua', await scrollToId('challenge-accept-btn'));
      const prompt = await waitFor('Gateway mở vòng thi đua', async () => {
        const { rounds } = await gatewayRequest('GET', '/v1/friend-challenges', owner.accessToken);
        return rounds.find(round => round.friendshipId === friend.id)?.questions?.[0]?.prompt;
      }, 8_000);
      await scrollToLabel(prompt);
    });
    await captureStep('62-cham-chi-xp', async () => {
      const { owner, peer } = await friends;
      for (const { accessToken } of [owner, peer]) {
        const state = await gatewayRequest('GET', '/v1/diligence/xp', accessToken);
        assert(state?.mode === 'off', 'Thiếu quyền bật chia sẻ XP thử');
        await gatewayRequest('POST', '/v1/diligence/xp/choice', accessToken, {
          share: true, policy: 'verified-xp-v2', revision: state.revision,
        });
      }
      await openCompeteScreen();
      await scrollToLabel('XP đã xác minh');
    });
    await captureStep('63-su-kien-nhom', async () => {
      const group = fixtures[1];
      if (group.status === 'rejected') throw group.reason;
      const { owner } = await friends;
      const { id } = await gatewayRequest('POST', '/smoke/group-event/' + group.value);
      const { events } = await gatewayRequest('GET', '/v1/private-events', owner.accessToken);
      assert(events.some(event => event.id === id), 'Gateway chưa trả lời mời sự kiện');
      await openCompeteScreen();
      await tapNode('đồng ý tham gia', await scrollToId('event-consent-' + id));
      await tapNode('tham gia sự kiện', await scrollToId('event-join-' + id));
      await waitFor('sự kiện đã tham gia', () => {
        const nodes = ui();
        return findLabel(nodes, 'Chung sức ôn từ') && !findId(nodes, 'event-join-' + id);
      }, 12_000);
    });
    // Chỉ cuộn vùng tin nhắn: trên Pixel 7, kéo từ 78% chiều cao màn hình
    // là vuốt vào ô soạn chứ không phải ScrollView. Thẻ luyện thanh có thể
    // đứng trước câu đố, không coi câu đố nằm ngoài viewport là không có thẻ.
    const chatLogBounds = nodes => {
      const composer = nodes.find(node => node.class === 'android.widget.EditText' &&
        (node['content-desc'] === 'Tin nhắn' || node.text === 'Nhắn...'));
      const composerTop = parseBounds(composer)?.top ?? viewportSize().height;
      const logs = nodes.filter(node => node.scrollable === 'true').map(parseBounds)
        .filter(bounds => bounds && bounds.bottom <= composerTop && bounds.bottom - bounds.top > 100 && bounds.right > bounds.left)
        .sort((a, b) => (b.bottom - b.top) * (b.right - b.left) - (a.bottom - a.top) * (a.right - a.left));
      assert(logs.length, 'Không tìm thấy vùng cuộn tin nhắn Gia sư');
      return logs[0];
    };
    const inChatLog = (node, log) => {
      const bounds = parseBounds(node);
      return bounds && bounds.bottom > bounds.top && bounds.right > bounds.left &&
        bounds.top >= log.top && bounds.bottom <= log.bottom && bounds.left >= log.left && bounds.right <= log.right;
    };
    const swipeChatLog = async (log, direction) => {
      const x = String(Math.floor((log.left + log.right) / 2));
      const y = fraction => String(Math.floor(log.top + (log.bottom - log.top) * fraction));
      shell('input', 'swipe', x, y(direction === 'down' ? 0.82 : 0.22),
        x, y(direction === 'down' ? 0.22 : 0.82), '350');
      await delay(400);
    };
    const scrollChatFor = async (description, pick, directions = ['down']) => {
      for (const direction of directions) {
        let previous = '';
        for (let attempt = 0; attempt <= 5; attempt += 1) {
          const nodes = ui();
          const log = chatLogBounds(nodes);
          const match = pick(nodes, log);
          if (match) return match;
          const signature = uiSignature(nodes);
          if (attempt === 5 || signature === previous) break;
          previous = signature;
          await swipeChatLog(log, direction);
        }
      }
      throw new Error('Không cuộn tới được ' + description + ' trong vùng tin nhắn');
    };
    const quizPrompt = 'Từ nào có dấu nặng?';
    const choices = ['bạn', 'bán', 'bàn'];
    const hasCopy = (nodes, copy) => nodes.some(node =>
      (node.text || '').includes(copy) || (node['content-desc'] || '').includes(copy));
    const choiceNodes = (nodes, log) => {
      const prompt = findLabel(nodes, quizPrompt);
      const options = choices.map(choice => findLabel(nodes, choice));
      return inChatLog(prompt, log) && options.every(option => option && option.enabled !== 'false' && inChatLog(option, log))
        ? options : undefined;
    };
    const quizOk = await captureStep('64-the-gia-su', async () => {
      await home();
      await tap('tab-cutit');
      await tapLabel('Tin nhắn');
      shell('input', 'text', 'do%svui%sthanh%sdieu');
      await hideKeyboard();
      await tapLabel('Gửi');
      // Gateway smoke tiêm provider fixture như #483; qua contract/SSE thật
      // nhưng KHÔNG gọi hoặc chứng minh provider AI bên ngoài.
      await waitFor('phản hồi fixture từ Gia sư', () => {
        const nodes = ui();
        return hasCopy(nodes, 'Bạn thử câu đố này nhé!') || findLabel(nodes, 'Luyện thanh điệu') || findLabel(nodes, quizPrompt);
      }, 15_000);
      await scrollChatFor('câu đố và đủ ba đáp án đang bật', choiceNodes);
    });
    if (quizOk) await captureStep('64-the-gia-su-after-answer', async () => {
      const options = await scrollChatFor('câu đố để chọn đáp án', choiceNodes);
      await tapNode('bạn', options[0]);
      // Chờ lượt trả lời tiếp theo thật sự đến từ Gateway fixture, chủ động
      // cuộn đúng vùng tin nhắn nếu câu mới đứng ngoài viewport.
      await waitFor('lời đáp sau chọn của Gia sư', async () => {
        const nodes = ui();
        const log = chatLogBounds(nodes);
        const reply = nodes.find(node => inChatLog(node, log) && hasCopy([node], 'Đúng rồi, giỏi quá!') && hasCopy([node], 'nhé?'));
        if (reply) return reply;
        await swipeChatLog(log, 'down');
      }, 15_000);
      // Xem lại thẻ đã trả lời để kiểm tra lựa chọn đã khóa và lý do còn đó.
      await scrollChatFor('câu đố đã khóa và giải thích đúng', (nodes, log) => {
        const feedback = findLabel(nodes, 'Đúng rồi!');
        const reason = nodes.find(node => inChatLog(node, log) && hasCopy([node], 'Dấu nặng là dấu chấm nằm dưới chữ a'));
        const locked = ['bạn, Đáp án đúng', 'bán', 'bàn'].every(label => nodes.some(node =>
          node.enabled === 'false' && inChatLog(node, log) && (node['content-desc'] === label || node.text === label)));
        return inChatLog(feedback, log) && reason && locked;
      }, ['up', 'down']);
    });
    // Chỉ nút radio chọn mảnh thật; SVG trang trí cũng có ID assemble-tone-icon-*.
    // Giữ đúng 3 lựa chọn mỗi nhóm, không đếm icon hoặc bấm vào con của nút.
    const toneChoiceIds = new Set(['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'].map(tone => 'assemble-tone-' + tone));
    const dictationPieces = (nodes, group) => nodes.filter(node => {
      const id = node['resource-id']?.replace(appId + ':id/', '') || '';
      const isChoice = group === 'tone' ? toneChoiceIds.has(id) : id.startsWith('assemble-' + group + '-');
      return isChoice && node.enabled !== 'false' && node.clickable === 'true' && node.class === 'android.widget.RadioButton';
    });
    const dictationOk = await captureStep('65-chinh-ta', async () => {
      await openChapterLesson('Vần dễ', 'Chính tả');
      await waitFor('bài ghép tiếng chính tả', () => findLabel(ui(), 'Ghép thành tiếng'), 12_000);
      const preview = await element('assemble-preview');
      assert((preview.text || '') === '—' || (preview['content-desc'] || '').endsWith('—'), 'Preview chính tả phải trống trước khi chọn');
      await waitFor('lưới chính tả 3×3', () => {
        const nodes = ui();
        return ['onset', 'rime', 'tone'].every(group =>
          new Set(dictationPieces(nodes, group).map(node => node['resource-id'])).size === 3);
      });
      await element('assemble-check', node => node.enabled === 'false');
    });
    if (dictationOk) await captureStep('65-chinh-ta-after-skip', async () => {
      // Chọn mảnh thật, preview phải thay đổi; chỉ có đủ ba nhóm mới bật Kiểm tra.
      const before = await element('assemble-preview');
      const previewCopy = node => node['content-desc'] || node.text || '';
      const choose = async group => tapNode('mảnh ' + group, await scrollToMatch(
        'mảnh ' + group, nodes => dictationPieces(nodes, group)[0]));
      await choose('tone');
      await element('assemble-preview', node => previewCopy(node) !== previewCopy(before));
      await choose('rime');
      await element('assemble-check', node => node.enabled === 'false');
      await choose('onset');
      await element('assemble-check', node => node.enabled !== 'false');

      // Ảnh chứng minh cả nút cuối nằm trong vùng cuộn; không chỉ tìm nửa nút bị cắt.
      const densities = Array.from(shell('wm', 'density').matchAll(/density:\s*(\d+)/gi), m => Number(m[1]));
      const density = densities.at(-1);
      assert(density > 0, 'Không đọc được mật độ màn hình');
      const minHeight = Math.floor(48 * density / 160) - 2;
      const skip = await scrollToMatch('toàn bộ nút Không nghe được lúc này', nodes => {
        const node = findId(nodes, 'assemble-skip');
        const bounds = parseBounds(node);
        return bounds && bounds.bottom - bounds.top >= minHeight ? node : undefined;
      });
      await screenshot('65-chinh-ta-bottom-action');
      await tapNode('Không nghe được lúc này', skip);
      // Bài có 6 câu nghe: phải để cả 6 câu chưa làm, không bị tính một lần sai.
      await waitFor('giữ lại 6 câu nghe', () => findLabel(ui(), 'Còn 6 câu nghe chưa làm'));
    });
    await captureStep('66-noi-dung-phat-hanh', async () => {
      const manifest = await gatewayRequest('GET', '/v1/content/manifest');
      assert(manifest.version > 0, 'Gateway chưa phát hành nội dung thử');
      await home();
      await waitFor('tên chương từ gói phát hành', () => findLabel(ui(), 'Nguyên âm · Bản phát hành thử'));
    });

    for (const [tab, label, name] of [
      ['tab-learn', 'Learn', '54-en-hoc'],
      ['tab-practice', 'Practice', '55-en-luyen-tap'],
      ['tab-cutit', 'Cu Tít', '56-en-cu-tit'],
      ['tab-friends', 'Friends', '57-en-ban-be'],
      ['tab-profile', 'Profile', '58-en-ho-so'],
    ]) {
      await captureStep(name, async () => {
        if (tab === 'tab-learn') {
          await openSettings();
          await tapNode('Ngôn ngữ', await scrollToId('settings-row-ngon-ngu'));
          await tap('lang-en');
          pressBack();
          await element('settings-scroll');
          await waitFor('Cài đặt bằng tiếng Anh', () => findLabel(ui(), 'Settings'), 10_000);
        }
        await home();
        await tap(tab, node => node['content-desc'] === label);
        await element(tab, node => node.selected === 'true');
        await element('tab-learn', node => node['content-desc'] === 'Learn');
      });
    }
    await captureStep('59-en-cai-dat', async () => {
      await openSettings('Settings');
      await waitFor('trang Settings', () => findLabel(ui(), 'Settings'), 10_000);
    });
    await captureStep('67-en-ban-do-hoc', async () => {
      await home();
      await element('tab-learn', node => node['content-desc'] === 'Learn' && node.selected === 'true');
      await waitFor('tên chương và bài tiếng Anh', () => {
        const nodes = ui();
        return findLabel(nodes, 'Vowels') && findLabel(nodes, 'a and o');
      });
    });
    await captureStep('68-huong-dan', async () => {
      await openSettings('Settings');
      await tapNode('How to use Cu Tít', await scrollToLabel('How to use Cu Tít'));
      await element('guide-search');
    });
    await captureStep('69-thong-bao', async () => {
      await home();
      await tap('tab-study-notifications');
      await element('notifications-scroll');
    });
    await captureStep('70-thi-dua', async () => {
      await home();
      await tap('tab-profile');
      await tapNode('Compete', await scrollToId('profile-compete'));
      await element('compete-scroll');
    });
    await captureStep('71-chat-menu', async () => {
      await openChatMoreMenu('More actions');
    });
  }],
];

for (const [name, check] of checks) {
  if (SHOTS_ONLY && (name === 'Bài tập nạp động' || name === 'Ghi âm')) continue;
  try {
    adb('logcat', '-c');
    await check();
    console.log('PASS ' + name);
  } catch (error) {
    process.exitCode = 1;
    console.error('FAIL ' + name + ' — ' + error.message);
    printFailureLogs(name === 'Đăng nhập');
    if (name === 'Đăng nhập') await printSafeAuthTrace();
    // Màn lúc hỏng (chỉ app với tài khoản thử; không chụp màn đăng nhập).
    try {
      if (name !== 'Đăng nhập') {
        console.error('Chữ trên màn: ' + ui().map(node => node.text).filter(Boolean).join(' | ').slice(0, 1500));
        await screenshot('loi-' + checks.findIndex(([label]) => label === name));
      }
    } catch { console.error('Không đọc được màn lúc hỏng.'); }
  }
}

// Xóa phiên thử trên AVD để bước gọi thoại tạo tài khoản riêng trên cùng APK.
try {
  shell('rm', '-f', dumpPath);
  assert(shell('pm', 'clear', appId).trim() === 'Success', 'Không xóa được phiên thử');
  introDone = false;
  await home();
} catch {
  console.error('Không đưa được app về màn chính sau smoke.');
  process.exitCode = 1;
} finally {
  if (hasAutofillService) {
    shell('settings', 'put', 'secure', 'autofill_service', autofillService);
  }
}
