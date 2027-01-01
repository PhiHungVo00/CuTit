import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';
import { openNav } from './helpers';

const eventsOn = process.env.VITE_PRIVATE_EVENTS_ENABLED === 'true';
const admin = `http://localhost:${ADMIN_PORT}`;
type Account = { userIdShort: string; roles: StaffRoleValue[] };

async function accountFixture(page: Page, account: Account) {
  const calls: string[] = [];
  await page.route(`http://localhost:${GATEWAY_PORT}/**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      'access-control-allow-origin': admin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(`${request.method()} ${path}`);
    const send = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (path.endsWith('/auth/refresh')) return send({ accessToken: 'fixture-admin', expiresIn: 600 });
    if (path.endsWith('/session')) return send(account);
    if (path.endsWith('/queue')) return send({ items: [], nextCursor: null, pendingCount: 0 });
    if (path.endsWith('/content/items')) return send({ items: [], total: 0 });
    return send({ error: 'not_found' }, 404);
  });
  return calls;
}

const openGuide = (page: Page, name = 'Hướng dẫn quản trị') => page.getByRole('button', { name, exact: true });
const skip = (page: Page) => page.getByRole('button', { name: 'Bỏ qua', exact: true });
const tour = (page: Page) => page.getByRole('dialog');
const next = (page: Page, lang: 'vi' | 'en' = 'vi') => tour(page).getByRole('button', { name: lang === 'vi' ? 'Tiếp theo' : 'Next' });
const step = (page: Page, id: string) => expect(tour(page)).toHaveAttribute('data-spotlight-step', id);

async function checkHole(page: Page, target: string) {
  await expect.poll(() => page.evaluate((selector) => {
    const control = document.querySelector(selector)?.getBoundingClientRect();
    const hole = document.querySelector('[data-spotlight-hole]')?.getBoundingClientRect();
    const card = document.querySelector('.ops-tour-card')?.getBoundingClientRect();
    if (!control || !hole || !card) return false;
    const fixture = document.elementFromPoint((control.left + control.right) / 2, (control.top + control.bottom) / 2);
    return hole.top <= control.top && hole.left <= control.left && hole.bottom >= control.bottom && hole.right >= control.right &&
      card.left >= 0 && card.right <= innerWidth + 1 && card.top >= 0 && card.bottom <= innerHeight + 1 &&
      (card.left >= hole.right || card.right <= hole.left || card.top >= hole.bottom || card.bottom <= hole.top) &&
      fixture instanceof HTMLDialogElement;
  }, target)).toBe(true);
}

test('ghi nhớ Bỏ qua riêng theo tài khoản và bộ vai trò, vẫn mở lại hướng dẫn được', async ({ page }) => {
  const account: Account = { userIdShort: 'abcd1234', roles: ['editor'] };
  await accountFixture(page, account);
  await page.goto(admin);
  await expect(skip(page)).toBeVisible();
  await skip(page).click();
  await expect(openGuide(page)).toBeFocused();
  await page.reload();
  await expect(openGuide(page)).toBeVisible();
  await expect(skip(page)).toHaveCount(0);
  await openGuide(page).click();
  await step(page, 'workspace');
  await next(page).click();
  await step(page, 'control-overview');
  await page.keyboard.press('Escape');
  await expect(openGuide(page)).toBeFocused();

  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await openGuide(page).click();
  await step(page, 'workspace');
  await next(page).click();
  await step(page, 'control-content');
  await expect(tour(page)).toContainText('Tìm học liệu');
  const editorSteps = (await tour(page).locator('.ops-tour-progress').textContent())?.split('/')[1];
  expect(editorSteps).toBe(eventsOn ? '7' : '6'); // tiêu đề, ô tìm, các mục và thẻ được cấp
  await page.keyboard.press('Escape');
  await expect(openGuide(page)).toBeFocused();

  account.roles = ['reviewer', 'editor'];
  await page.reload();
  await expect(skip(page)).toBeVisible();
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await openGuide(page).click();
  await step(page, 'workspace');
  await expect(tour(page)).toContainText('Có thể duyệt');
  await expect(tour(page).locator('.ops-tour-progress')).toHaveText(eventsOn ? 'Bước 1/8' : 'Bước 1/7');
  for (let i = 0; i < 6; i++) await next(page).click();
  await step(page, 'nav-tab-bai-hoc-phat-hanh');
  if (eventsOn) {
    await next(page).click();
    await step(page, 'nav-sec-nguoi-hoc');
  }
  await expect(tour(page)).not.toContainText('quay về bản phát hành trước');
  await tour(page).getByRole('button', { name: 'Xong', exact: true }).click();
  await expect(openGuide(page)).toBeFocused();
  account.roles.reverse();
  await page.reload();
  await expect(openGuide(page)).toBeVisible();
  await expect(skip(page)).toHaveCount(0);
  account.userIdShort = 'efgh5678';
  await page.reload();
  await expect(skip(page)).toBeVisible();
  account.roles = ['support'];
  await page.reload();
  await expect(page.getByRole('button', { name: 'Đăng xuất' })).toBeVisible();
  // Hỗ trợ nay có mục Góp ý (23/12) nên cũng được mời xem hướng dẫn, và chỉ thấy đúng mục được cấp.
  await expect(skip(page)).toBeVisible();
  await skip(page).click();
  await expect(openGuide(page)).toBeVisible();
  await expect(page.locator('#ops-nav').getByRole('button', { name: 'Cần xử lý', exact: true })).toBeVisible();
  await expect(page.locator('#ops-nav').getByRole('button', { name: /Báo cáo vi phạm|Hệ thống|Bài học/ })).toHaveCount(0);
});

test('rọi đúng điều khiển thật, không cho kích hoạt nền, bàn phím + thiếu đích + đổi kích thước', async ({ page, context }) => {
  const calls = await accountFixture(page, { userIdShort: 'abcd1234', roles: ['owner'] });
  await page.setViewportSize({ width: 320, height: 750 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(admin);
  await openNav(page, 'Cần xử lý', 'Góp ý');
  const opener = openGuide(page);
  await expect(page.getByRole('heading', { name: 'Góp ý chờ xử lý' })).toBeVisible();
  await expect(page.getByText('Không có góp ý nào khớp bộ lọc.')).toBeVisible();
  const before = calls.slice();
  await context.setOffline(true);
  await opener.focus();
  await page.keyboard.press('Enter');
  await step(page, 'workspace');
  await checkHole(page, '[data-admin-guide="view"]');
  await expect(tour(page).getByRole('heading')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(next(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tour(page).getByRole('button', { name: 'Bỏ qua' })).toBeFocused();
  await next(page).click();
  await step(page, 'control-queue');
  await checkHole(page, '.ops-swap .filters select');
  await next(page).click();
  await step(page, 'nav-sec-tong-quan');
  await checkHole(page, '[data-admin-guide="nav-sec-tong-quan"]');
  await next(page).click();
  await step(page, 'nav-sec-bai-hoc');
  await checkHole(page, '[data-admin-guide="nav-sec-bai-hoc"]');

  // Nút biến mất (vai trò khác/DOM đổi) thì không bị kẹt; đi tới đích kế tiếp còn tồn tại.
  await page.evaluate(() => document.querySelector('[data-admin-guide="nav-sec-can-xu-ly"]')?.removeAttribute('data-admin-guide'));
  await next(page).click();
  await step(page, 'nav-tab-can-xu-ly-gop-y');
  await checkHole(page, '[data-admin-guide="nav-tab-can-xu-ly-gop-y"]');
  await next(page).click();
  await step(page, 'nav-tab-can-xu-ly-bao-cao');
  await checkHole(page, '[data-admin-guide="nav-tab-can-xu-ly-bao-cao"]');
  await next(page).click();
  await step(page, 'nav-sec-nguoi-hoc');
  await checkHole(page, '[data-admin-guide="nav-sec-nguoi-hoc"]');
  await page.setViewportSize({ width: 1280, height: 830 });
  await checkHole(page, '[data-admin-guide="nav-sec-nguoi-hoc"]');
  const box = (await page.locator('[data-admin-guide="nav-sec-nguoi-hoc"]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await step(page, 'nav-sec-nguoi-hoc'); // điểm sáng chỉ để chỉ dẫn, click không mở trang nền
  expect(await tour(page).evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await tour(page).getByRole('button', { name: 'Quay lại' }).click();
  await step(page, 'nav-tab-can-xu-ly-bao-cao');
  await tour(page).getByRole('button', { name: 'Quay lại' }).click();
  await step(page, 'nav-tab-can-xu-ly-gop-y');
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(calls).toEqual(before);

  await context.setOffline(false);
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await openNav(page, 'Lessons', 'Author', 'Content library', 'en');
  await page.getByRole('searchbox').waitFor();
  await openGuide(page, 'Admin guide').click();
  await step(page, 'workspace');
  await next(page, 'en').click();
  await step(page, 'control-content');
  await expect(tour(page)).toContainText('Search library');
  await checkHole(page, '.ops-swap input[type="search"]');
  expect(calls.filter((call) => !/^GET |^POST \/admin\/v1\/auth\/refresh$/.test(call))).toEqual([]);
});

test('kho lưu trữ bị chặn vẫn mở và thoát được hướng dẫn', async ({ page }) => {
  await page.addInitScript(() => {
    const fail = () => { throw new DOMException('Storage unavailable', 'SecurityError'); };
    Storage.prototype.getItem = fail;
    Storage.prototype.setItem = fail;
  });
  await accountFixture(page, { userIdShort: 'abcd1234', roles: ['editor'] });
  await page.goto(admin);
  await skip(page).click();
  await openGuide(page).click();
  await step(page, 'workspace');
  await tour(page).getByRole('button', { name: 'Bỏ qua' }).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(skip(page)).toHaveCount(0);
  await expect(openGuide(page)).toBeFocused();
});
