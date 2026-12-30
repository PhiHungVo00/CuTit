/**
 * Chụp bản web ở đúng cỡ Pixel 7 của máy ảo RN, cùng Gateway thử (smoke-gateway.mjs), cùng tên ảnh với
 * emulator-smoke.mjs để đặt cạnh nhau. Chỉ để so giao diện: tài khoản thử dùng một lần, không in token hay mã khôi phục.
 * Chạy trong CI (.github/workflows/so-man-hinh-rn.yml) với vite preview ở http://localhost:5173.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const { chromium } = createRequire(join(root, 'apps/host-shell/package.json'))('@playwright/test');
const ORIGIN = 'http://localhost:5173';
const GATEWAY = 'http://localhost:4030';
const OUT = resolve(process.env.SHOT_OUT_DIR || 'anh-web');
mkdirSync(OUT, { recursive: true });

async function api(method, path, token, body) {
  const response = await fetch(GATEWAY + path, {
    method,
    headers: { ...(token && { authorization: 'Bearer ' + token }), ...(body !== undefined && { 'content-type': 'application/json' }) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(method + ' ' + path.replace(/[0-9a-f-]{36}/gi, ':id') + ' HTTP ' + response.status);
  if (response.status !== 204) return response.json();
}

// Pixel 7 trên máy ảo: 1080×2400 ở 420 dpi, bỏ thanh trạng thái và thanh hệ thống.
// AVD cục bộ có thể dành vùng an toàn khác CI. Đo vùng còn lại theo dp trước khi chụp.
const viewportHeight = Number(process.env.SHOT_VIEWPORT_HEIGHT ?? 866);
if (!Number.isSafeInteger(viewportHeight) || viewportHeight <= 0) {
  throw new Error('SHOT_VIEWPORT_HEIGHT phải là số nguyên dương');
}
const browser = await chromium.launch({ channel: 'chrome' });
const contextOptions = {
  baseURL: ORIGIN, locale: 'vi-VN', viewport: { width: 411, height: viewportHeight }, deviceScaleFactor: 2,
  isMobile: true, hasTouch: true, colorScheme: 'light', reducedMotion: 'reduce',
};

async function newPage({ fresh = false, lang = 'vi' } = {}) {
  const context = await browser.newContext(contextOptions);
  await context.addInitScript(({ skipIntro, language }) => {
    if (!skipIntro) return;
    localStorage.setItem('becutit.welcome', '1');
    localStorage.setItem('becutit.learner-tour', '1');
    for (const id of ['luyen-tap-chung', 'hoi-thoai', 'ban-be', 'ho-so', 'on-tap', 'phat-am', 'ghep-cau', 'xung-ho', 'nhap-vai', 'bai-hoc']) {
      localStorage.setItem(`becutit.tour.${id}`, '1');
    }
    if (!localStorage.getItem('becutit.device'))
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { theme: 'light', seenBubbleIntro: true, reducedMotion: true } }));
    if (!localStorage.getItem('becutit.learner'))
      localStorage.setItem('becutit.learner', JSON.stringify({ version: 4, state: { languageChosen: true, preferences: { uiLanguage: language } } }));
  }, { skipIntro: !fresh, language: lang });
  return context.newPage();
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
  await page.locator('.screen-fallback, main [aria-busy="true"]').first().waitFor({ state: 'detached', timeout: 8_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}

/** Ảnh màn đầu, rồi cuộn khung cuộn lớn nhất đang thấy (kể cả hộp thoại) và chụp tiếp tới hết. */
async function shot(page, name, { scroll = true } = {}) {
  await settle(page);
  await page.screenshot({ path: join(OUT, name + '.png'), animations: 'disabled' });
  for (let index = 1; scroll && index <= 5; index += 1) {
    const moved = await page.evaluate(() => {
      const dialog = [...document.querySelectorAll('dialog[open], [role="dialog"]')].at(-1);
      const pool = dialog ? [dialog, ...dialog.querySelectorAll('*')] : [document.scrollingElement, ...document.querySelectorAll('main, main *, .shell-main')];
      const target = pool.filter(node => node && node.scrollHeight > node.clientHeight + 8 && node.clientHeight > 200 &&
        (node === document.scrollingElement || /auto|scroll/.test(getComputedStyle(node).overflowY)))
        .sort((a, b) => b.clientHeight - a.clientHeight)[0];
      if (!target) return false;
      const before = target.scrollTop;
      target.scrollTo({ top: before + target.clientHeight * 0.5, behavior: 'instant' });
      return target.scrollTop > before + 4;
    });
    if (!moved) break;
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(OUT, `${name}-c${index}.png`), animations: 'disabled' });
  }
}

let failures = 0;
async function step(name, page, action, options) {
  try {
    await action();
    await shot(page, name, options);
    console.log('PASS ảnh web ' + name);
    return true;
  } catch (error) {
    failures += 1;
    console.error('FAIL ảnh web ' + name + ' — ' + String(error.message).split('\n')[0].slice(0, 200));
    await page.screenshot({ path: join(OUT, 'loi-' + name + '.png') }).catch(() => {});
    return false;
  }
}
const open = (page, path) => async () => { await page.goto(path, { waitUntil: 'domcontentloaded' }); };

// Khách mới: màn chào, hướng dẫn, rồi bong bóng
{
  const page = await newPage({ fresh: true });
  await step('00-man-chao', page, async () => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByText('Học thử, chưa cần tài khoản').waitFor({ timeout: 8_000 });
  });
  await step('00-huong-dan-1', page, async () => { await page.getByText('Học thử, chưa cần tài khoản').click(); });
  await step('00-bong-bong', page, async () => {
    await page.getByRole('button', { name: 'Bỏ qua' }).click();
    await page.getByRole('button', { name: 'Đã hiểu' }).first().waitFor({ timeout: 8_000 });
  });
  await step('01-trang-chu', page, async () => { await page.getByRole('button', { name: 'Đã hiểu' }).first().click(); });
  await page.context().close();
}
{
  const page = await newPage();
  for (const [name, path] of [['06-luyen-tap', '/luyen-tap-chung'], ['07-ho-so', '/ho-so'], ['08-cu-tit', '/hoi-thoai'], ['09-ban-be', '/ban-be'], ['02-form-dang-nhap', '/dang-nhap'], ['02b-dang-ky', '/dang-nhap?tab=dang-ky']])
    await step(name, page, open(page, path));
  await step('02c-quen-mat-khau', page, async () => {
    await page.goto('/dang-nhap');
    await page.getByRole('button', { name: 'Quên mật khẩu?' }).click();
  });
  await page.context().close();
}

// Tài khoản thử có một bạn, một nhóm và một vòng thi đua như emulator-smoke.mjs
const password = 'Smoke9' + randomBytes(12).toString('hex');
const username = 'smoke' + randomBytes(6).toString('hex');
const handle = 'mai.' + randomBytes(6).toString('hex');
const owner = await api('POST', '/v1/auth/register', undefined, { username, password });
const peer = await api('POST', '/v1/auth/register', undefined, { username: handle, password });
for (const [account, displayName, name] of [[owner, 'Người học thử', username], [peer, 'Mai thử nghiệm', handle]]) {
  await api('PUT', '/v1/me/age', account.accessToken, { birthYear: 1995 });
  await api('PUT', '/v1/friends/profile', account.accessToken, { displayName });
  await api('PUT', '/v1/chat/handle', account.accessToken, { handle: name });
}

const page = await newPage();
await page.goto('/dang-nhap');
await page.getByLabel('Tên đăng nhập').fill(username);
await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
await page.locator('form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
await page.waitForURL(/\/ho-so$/, { timeout: 15_000 });

for (const [name, path] of [
  ['10-bai-hoc', '/bai-hoc/u0al1'], ['11-on-tap', '/on-tap'], ['12-luyen-cau', '/luyen-tap'], ['13-ghep-cau', '/ghep-cau'],
  ['14-cai-dat', '/cai-dat'], ['15-phat-am', '/phat-am'], ['16-phong-thanh', '/phong-thanh'], ['17-phuong-ngu', '/phuong-ngu'],
  ['18-xung-ho', '/xung-ho'], ['19-van-hoa', '/van-hoa'], ['20-cai-dat-giao-dien', '/cai-dat/giao-dien'], ['21-cai-dat-ngon-ngu', '/cai-dat/ngon-ngu'],
  ['22-cai-dat-hoc', '/cai-dat/hoc'], ['23-cai-dat-am-thanh', '/cai-dat/am-thanh'], ['24-cai-dat-chuyen-dong', '/cai-dat/chuyen-dong'],
  ['25-cai-dat-quyen-rieng-tu', '/cai-dat/quyen-rieng-tu'], ['27-quyen-rieng-tu', '/quyen-rieng-tu'],
  ['29-tro-giup', '/tro-giup'], ['30-huong-dan', '/huong-dan'], ['31-gop-y', '/gop-y'], ['32-gop-y-cua-toi', '/gop-y/cua-toi'],
  ['33-tinh-trang', '/tinh-trang'], ['34-dieu-khoan', '/dieu-khoan'], ['35-bat-dau', '/bat-dau'], ['36-nhan-vat', '/ho-so/nhan-vat'],
  ['37-ten-hien-thi', '/ho-so/ten-hien-thi'], ['38-tien-do', '/tien-do'], ['40-tim-ban', '/ban-be/tim'], ['41-ma-moi', '/moi'],
  ['42-nhap-vai', '/nhap-vai'], ['48-xoa-tai-khoan-huong-dan', '/xoa-tai-khoan'],
]) await step(name, page, open(page, path));

await step('26-cai-dat-tai-khoan', page, async () => {
  await page.goto('/cai-dat/tai-khoan');
  await settle(page);
  if (await page.getByTestId('recovery-code').count()) throw new Error('đang hiện mã khôi phục, không chụp');
});
await step('28-xoa-tai-khoan', page, async () => { await page.getByRole('button', { name: /^Xóa tài khoản/ }).first().click(); });
await step('39-vuot-cap', page, async () => { await page.goto('/'); await page.getByRole('link', { name: 'Vượt cấp' }).click(); });
await step('43-nhap-vai-phien', page, async () => {
  await page.goto('/nhap-vai');
  await settle(page);
  await page.locator('main').getByRole('button').filter({ hasText: /./ }).nth(0).click();
});
await step('44-goi-cu-tit', page, async () => {
  await page.goto('/hoi-thoai');
  await page.getByRole('button', { name: 'Gọi thường', exact: true }).first().click({ timeout: 6_000 });
}, { scroll: false });
await step('44b-goi-man-cho', page, async () => {
  await page.getByRole('button', { name: 'Đã hiểu, tiếp tục' }).click();
  await page.getByRole('button', { name: 'Gõ thay nói' }).waitFor();
}, { scroll: false });
await step('44c-dang-goi-go-chu', page, async () => {
  await page.getByRole('button', { name: 'Gõ thay nói' }).click();
  await page.getByRole('button', { name: 'Gác máy' }).waitFor();
}, { scroll: false });
await step('44d-goi-tong-ket', page, async () => { await page.getByRole('button', { name: 'Gác máy' }).click(); }, { scroll: false });
await step('45-hoc-them', page, async () => { await page.goto('/'); await page.getByRole('button', { name: 'Thêm', exact: true }).click(); });
await step('46-muc-tieu-nhac-hoc', page, async () => { await page.getByRole('button', { name: 'Huy hiệu & nhắc học' }).click(); });
await step('47-camera-tu-vung', page, async () => {
  await page.goto('/hoi-thoai');
  await page.getByRole('button', { name: 'Thêm tiện ích', exact: true }).click();
  await page.locator('#chat-more-menu').getByRole('button', { name: 'Học từ trong ảnh', exact: true }).click();
});
await step('68-chon-chuong', page, async () => { await page.goto('/'); await page.getByRole('button', { name: /^Chương \d/ }).click(); });
await step('69-lich-su-chat', page, async () => { await page.goto('/hoi-thoai'); await page.getByRole('button', { name: /lịch sử/i }).first().click(); });

await step('50-on-tap-co-the', page, async () => {
  await page.goto('/phuong-ngu');
  await settle(page);
  await page.locator('main').getByRole('button', { name: /Lưu/ }).first().click();
  await page.goto('/on-tap');
  await page.getByRole('button', { name: /^Ôn \d+ thẻ/ }).click();
});

try {
  await api('POST', '/v1/friends/requests', owner.accessToken, { handle });
  const { requests } = await api('GET', '/v1/friends/requests', peer.accessToken);
  await api('POST', `/v1/friends/requests/${requests[0].id}/accept`, peer.accessToken);
  const { friends } = await api('GET', '/v1/friends', owner.accessToken);
  const friend = friends.find(entry => entry.displayName === 'Mai thử nghiệm');
  const send = async (data, body) => {
    const { id } = await api('POST', '/v1/chat/conversations', owner.accessToken, data);
    await api('POST', `/v1/chat/conversations/${id}/messages`, owner.accessToken, { clientMsgId: randomUUID(), kind: 'text', body });
    return id;
  };
  const dm = await send({ peerFriendshipId: friend.id }, 'Chào bạn, mình cùng học tiếng Việt nhé!');
  const group = await send({ title: 'Nhóm học thử', memberIds: [peer.userId] }, 'Chào cả nhóm, hôm nay mình ôn từ mới.');
  await step('51-hop-thu', page, open(page, '/tin-nhan'));
  await step('52-chat-ban-be', page, open(page, '/tin-nhan/' + dm));
  await step('53-chat-nhom', page, open(page, '/tin-nhan/' + group));
  await step('53b-thong-tin-nhom', page, open(page, `/tin-nhan/${group}/thong-tin`));
  await api('POST', '/v1/friend-challenges/' + friend.id, peer.accessToken, { action: 'invite' });
  await step('61-thi-dua-ban-be', page, async () => {
    // Các bước trên vừa đọc danh sách bạn nhiều lần; đợi qua giới hạn số lần của Gateway.
    await page.waitForTimeout(61_000);
    await page.goto('/ban-be');
    await page.getByRole('button', { name: /Nhận lời|Đồng ý/ }).first().click({ timeout: 8_000 });
    await page.waitForTimeout(1_500);
  });
  for (const { accessToken } of [owner, peer]) {
    const state = await api('GET', '/v1/diligence/xp', accessToken);
    await api('POST', '/v1/diligence/xp/choice', accessToken, { share: true, policy: 'verified-xp-v2', revision: state.revision });
  }
  await step('62-cham-chi-xp', page, open(page, '/ban-be'));
  await api('POST', '/smoke/group-event/' + group);
  await step('63-su-kien-nhom', page, open(page, '/ban-be'));
} catch (error) {
  failures += 1;
  console.error('FAIL dựng bạn bè thử — ' + String(error.message).slice(0, 200));
}

await step('64-the-gia-su', page, async () => {
  await page.goto('/hoi-thoai');
  await settle(page);
  await page.getByPlaceholder(/^Nhắn/).first().fill('đố vui thanh điệu');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  const consent = page.getByRole('dialog').getByRole('button', { name: /Đồng ý/ });
  await consent.first().click({ timeout: 3_000 }).catch(() => {});
  await page.getByText('Từ nào có dấu nặng?').first().waitFor({ timeout: 15_000 });
});

await step('60-to-chu', page, open(page, '/bai-hoc/u0bl6'));
await step('65-chinh-ta-bottom-action', page, open(page, '/bai-hoc/u0dl14'));

// Đi hết bài đầu, chọn đáp án đầu mỗi câu như máy ảo
try {
  const lesson = await newPage();
  await lesson.goto('/bai-hoc/u0al1');
  const section = lesson.locator('section[aria-labelledby="ct-ex-q"]');
  const title = lesson.locator('#ct-sum, #ct-pending');
  for (let index = 1; index <= 40; index += 1) {
    const label = '7' + String(index).padStart(2, '0') + '-bai-buoc';
    await section.or(title).first().waitFor({ timeout: 12_000 });
    await settle(lesson);
    await lesson.screenshot({ path: join(OUT, label + '.png') });
    if (await lesson.locator('#ct-sum').isVisible()) { await shot(lesson, '780-bai-tong-ket'); break; }
    if (await lesson.locator('#ct-pending').isVisible()) {
      await shot(lesson, '779-bai-con-cau');
      await lesson.goto('/cai-dat/hoc');
      const toggle = lesson.getByRole('switch', { name: 'Bài nói' });
      if (await toggle.isChecked()) await toggle.click();
      await lesson.goto('/bai-hoc/u0al1');
      continue;
    }
    const teach = section.getByRole('button', { name: 'Tiếp tục', exact: true });
    if (await teach.isVisible()) { await teach.click(); continue; }
    const choices = section.getByRole('group', { name: 'Lựa chọn' });
    if (await choices.isVisible()) {
      await choices.getByRole('button').first().click();
      await lesson.waitForTimeout(900);
      await lesson.screenshot({ path: join(OUT, label + '-tra-loi.png') });
      await section.getByRole('button', { name: 'Tiếp →' }).click();
      continue;
    }
    await section.getByRole('button', { name: /Không (?:nghe|nói) được lúc này/ }).click();
  }
  console.log('PASS ảnh web bài học');
  await lesson.context().close();
} catch (error) {
  failures += 1;
  console.error('FAIL ảnh web bài học — ' + String(error.message).split('\n')[0].slice(0, 200));
}

{
  const english = await newPage({ lang: 'en' });
  for (const [name, path] of [['54-en-hoc', '/'], ['55-en-luyen-tap', '/luyen-tap-chung'], ['56-en-cu-tit', '/hoi-thoai'], ['57-en-ban-be', '/ban-be'], ['58-en-ho-so', '/ho-so'], ['59-en-cai-dat', '/cai-dat']])
    await step(name, english, open(english, path));
}
await browser.close();
console.log('Ảnh web xong, lỗi: ' + failures);
