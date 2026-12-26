import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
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

function ui() {
  const dump = adb('shell', 'uiautomator', 'dump', dumpPath).toString();
  if (!dump.includes('dumped to:')) throw new Error('Chưa đọc được cây giao diện');
  const xml = adb('exec-out', 'cat', dumpPath).toString();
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
      const value = read();
      if (value) return value;
    } catch (error) {
      lastError = error.message;
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error('Hết thời gian chờ ' + description + (lastError ? ' (' + lastError + ')' : ''));
}

function element(id, matches = () => true) {
  return waitFor(id, () => {
    const node = findId(ui(), id);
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

async function enterCredentials() {
  const nameField = await tap('login-username');
  if (nameField.text !== username) shell('input', 'text', username);
  await tap('login-password');
  shell('input', 'text', password);
  // Ẩn bàn phím để nút gửi hiện trọn vẹn.
  if (/\bmInputShown=true\b/.test(shell('dumpsys', 'input_method'))) {
    shell('input', 'keyevent', 'KEYCODE_BACK');
    // Chờ bàn phím ẩn hẳn, nếu không cú bấm kế tiếp dễ trúng lúc bố cục còn đang trượt.
    await waitFor('bàn phím ẩn', () => !/\bmInputShown=true\b/.test(shell('dumpsys', 'input_method')));
    await delay(600);
  }
}

async function home() {
  shell('am', 'force-stop', appId);
  const result = shell('am', 'start', '-W', '-n', appId + '/.MainActivity');
  assert(result.includes('Status: ok'), 'Không mở được MainActivity');
  await element('tab-profile');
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

async function tapLabel(label, timeout = 25_000) {
  const node = await waitFor(label, () => findLabel(ui(), label), timeout);
  return tapNode(label, node);
}

async function scrollToMatch(description, find, maxSwipes = 8) {
  const { width, height } = viewportSize();
  const x = String(Math.floor(width / 2));
  let prevSig = '';
  let unchanged = 0;
  for (let attempt = 0; attempt <= maxSwipes; attempt += 1) {
    const nodes = ui();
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

async function openSettings() {
  await openExperiments();
  const gear = await waitFor('nút Cài đặt', () => ui().find(node => node['content-desc'] === 'Cài đặt'));
  await tapNode('nút Cài đặt', gear);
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
  const helpRow = await scrollToLabel('Trợ giúp & góp ý');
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
    try {
      await screenshot('loi-' + name);
    } catch {
      console.error('Không chụp được ảnh lỗi cho ' + name);
    }
    return false;
  }
}

async function openExperiments(targetId) {
  await home();
  await tap('tab-profile');
  await element('profile-scroll');
  if (targetId) {
    await scrollToId(targetId);
  }
}

async function screenshot(name) {
  const directory = join(process.env.RUNNER_TEMP, 'cutit-rn-screenshots');
  const png = adb('exec-out', 'screencap', '-p');
  assert(png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'Ảnh PNG không hợp lệ');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name + '.png'), png);
}

function logcat(...filters) {
  return adb('logcat', '-d', '-t', '1500', '-v', 'brief', ...filters).toString();
}

function printFailureLogs() {
  try {
    const logs = logcat()
      .split(/\r?\n/)
      .filter(line => /^[VDIWEAF]\/(?:ReactNativeJS|ReactNative|ScriptManager|RePack|CuTit[\w.-]*)\s*\(|^[EF]\//.test(line))
      .slice(-100)
      .join('\n')
      .replaceAll(password, '[REDACTED]')
      .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
      .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, '[REDACTED]')
      .replace(/\b(?:[0-9A-HJKMNP-TV-Z]{4}[- ]){3}[0-9A-HJKMNP-TV-Z]{4}\b|\b[0-9A-HJKMNP-TV-Z]{16}\b/gi, '[REDACTED]');
    console.error(logs || 'Không có dòng logcat khớp bộ lọc.');
  } catch {
    console.error('Không đọc được logcat.');
  }
}

assert(process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux' &&
  process.env.RUNNER_TEMP, 'Cần runner Linux của GitHub Actions');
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
    await enterCredentials();
    await tap('login-register');
    await element('login-status', signedIn);
    await tap('login-logout');
    await element('login-username');
    await enterCredentials();
    await tap('login-submit');
    await element('login-status', signedIn);
    await openExperiments('nav-login');
    await tap('nav-login');
    await element('login-status', signedIn);
    await tap('login-check');
    const nodes = await waitFor('phiên hợp lệ', () => {
      const current = ui();
      return current.some(node => node.text === 'Phiên đăng nhập hợp lệ.') && current;
    });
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
    shell('pm', 'grant', appId, 'android.permission.RECORD_AUDIO');
    await openExperiments('nav-record');
    await tap('nav-record');
    await tap('record-toggle');
    const stop = node => node['content-desc'] === 'Dừng ghi âm';
    await element('record-toggle', stop);
    await delay(3_000);
    await tap('record-toggle', stop);
    await element('record-result');
    await screenshot('05-ghi-am');
    const recording = await waitFor('log CuTitRecord', () =>
      logcat('CuTitRecord:I', '*:S').match(
        /sampleRate=(\d+) channels=(\d+) bits(?:PerSample)?=(\d+) durationMs=([\d.]+) bytes=(\d+) rms=([0-9.Ee+-]+)/,
      ));
    const [, rate, channels, bits, duration, bytes, rmsText] = recording;
    const rms = Number(rmsText);
    assert(Number.isFinite(rms) && rms >= 0, 'RMS không hợp lệ');
    console.log('CuTitRecord: sampleRate=' + rate + ' channels=' + channels +
      ' bits=' + bits + ' durationMs=' + duration + ' rms=' + rms);
    if (rms < 0.001) console.log('Bản ghi gần như im lặng.');
    assert(rate === '16000' && channels === '1' && bits === '16', 'Sai định dạng PCM');
    assert(Number(duration) >= 3_000 && Number(bytes) > 44, 'Bản ghi thiếu dữ liệu hoặc ngắn hơn 3 giây');
    assert(rms >= 0.001, 'Bản ghi im lặng: micro ảo không đưa được âm vào app (rms=' + rms + ')');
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
      const node = await scrollToLabel('Làm quen & xếp lớp');
      await tapNode('Làm quen & xếp lớp', node);
    });
    if (startOk) await backIfNotOn('profile-scroll');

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

    // Bạn bè: tìm bạn / cổng tuổi, mã mời (40-41)
    const findFriendOk = await captureStep('40-tim-ban', async () => {
      await home();
      await tap('tab-friends');
      const node = await scrollToId('friends-find-btn');
      await tapNode('friends-find-btn', node);
    });
    await captureStep('41-ma-moi', async () => {
      assert(accountSessionVerified, 'Cần phiên tài khoản từ bước Đăng nhập để mở Nhập mã mời.');
      if (!findFriendOk) {
        await home();
        await tap('tab-friends');
        const node = await scrollToId('friends-find-btn');
        await tapNode('friends-find-btn', node);
      }
      const node = await scrollToLabel('Nhập mã mời');
      await tapNode('Nhập mã mời', node);
      await waitFor('màn Kết bạn bằng mã mời', () => findLabel(ui(), 'Kết bạn bằng mã mời'));
    });

    // Cu Tít: nhập vai, phiên nhập vai, gọi thoại Cu Tít (42-44)
    await captureStep('42-nhap-vai', async () => {
      await home();
      await tap('tab-cutit');
      const node = await scrollToLabel('Nhập vai');
      await tapNode('Nhập vai', node);
      await element('roleplay-scroll');
    });
    await captureStep('43-nhap-vai-phien', async () => {
      await ensureScreen('roleplay-scroll', async () => {
        await home();
        await tap('tab-cutit');
        const node = await scrollToLabel('Nhập vai');
        await tapNode('Nhập vai', node);
        await element('roleplay-scroll');
      });
      const scenario = await scrollToId('roleplay-scenario-sc1');
      await tapNode('roleplay-scenario-sc1', scenario);
    });
    await captureStep('44-goi-cu-tit', async () => {
      await home();
      await tap('tab-cutit');
      await tapLabel('Gọi thường');
    });
  }],
];

for (const [name, check] of checks) {
  try {
    adb('logcat', '-c');
    await check();
    console.log('PASS ' + name);
  } catch (error) {
    process.exitCode = 1;
    console.error('FAIL ' + name + ' — ' + error.message);
    printFailureLogs();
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
  await home();
} catch {
  console.error('Không đưa được app về màn chính sau smoke.');
  process.exitCode = 1;
} finally {
  if (hasAutofillService) {
    shell('settings', 'put', 'secure', 'autofill_service', autofillService);
  }
}
