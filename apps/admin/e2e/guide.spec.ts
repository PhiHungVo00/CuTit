import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';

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

test('hướng dẫn: bỏ qua, mở lại; ghi nhớ riêng theo tài khoản và các vai trò', async ({ page }) => {
  const account: Account = { userIdShort: 'abcd1234', roles: ['editor'] };
  await accountFixture(page, account);
  await page.goto(admin);
  await expect(skip(page)).toBeVisible();
  await skip(page).click();
  await expect(openGuide(page)).toBeFocused();
  await expect(skip(page)).toHaveCount(0);
  await page.reload();
  await expect(openGuide(page)).toBeVisible();
  await expect(skip(page)).toHaveCount(0);
  await openGuide(page).click();
  await expect(page.getByRole('heading', { name: 'Bạn có thể làm gì?' })).toBeVisible();

  account.roles = ['reviewer', 'editor'];
  await page.reload();
  await expect(skip(page)).toBeVisible();
  await openGuide(page).click();
  await expect(page.getByRole('button', { name: 'Mở Phát hành' })).toBeVisible();
  await expect(page.getByText(/quay về bản phát hành trước/i)).toHaveCount(0);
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
  await expect(openGuide(page)).toHaveCount(0);
  await expect(page.locator('#ops-nav')).toHaveCount(0);
});

test('hướng dẫn: theo đúng menu, thao tác bàn phím và không cần mạng sau khi đăng nhập', async ({ page, context }) => {
  const calls = await accountFixture(page, { userIdShort: 'abcd1234', roles: ['owner'] });
  await page.setViewportSize({ width: 320, height: 750 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(admin);
  const opener = openGuide(page);
  await expect(opener).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Góp ý chờ xử lý' })).toBeVisible();
  const before = calls.slice();
  await context.setOffline(true);
  await opener.focus();
  await page.keyboard.press('Enter');
  const guide = page.getByRole('region', { name: 'Bạn có thể làm gì?' });
  await expect(guide).toBeVisible();
  const navNames = await page.locator('#ops-nav button').allTextContents();
  expect(await guide.locator('h3').allTextContents()).toEqual(navNames);
  await expect(guide.getByText(/quay về bản phát hành trước/i)).toBeVisible();
  await expect(opener).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(guide.getByRole('button', { name: 'Mở Báo cáo chat' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await expect(opener).toBeFocused();
  expect(calls).toEqual(before);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await openGuide(page, 'Admin guide').click();
  const guideEN = page.getByRole('region', { name: 'What can you do?' });
  await expect(guideEN).toBeVisible();
  expect(await guideEN.locator('h3').allTextContents()).toEqual(await page.locator('#ops-nav button').allTextContents());
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await guideEN.evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await guideEN.getByRole('button', { name: 'Open Content', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Content', level: 1 })).toBeFocused();
  await expect(guideEN).toBeHidden();
  expect(calls.filter((call) => !/^GET |^POST \/admin\/v1\/auth\/refresh$/.test(call))).toEqual([]);
});

test('không lưu được trạng thái vẫn xem, bỏ qua và mở lại hướng dẫn được', async ({ page }) => {
  await page.addInitScript(() => {
    const fail = () => { throw new DOMException('Storage unavailable', 'SecurityError'); };
    Storage.prototype.getItem = fail;
    Storage.prototype.setItem = fail;
  });
  await accountFixture(page, { userIdShort: 'abcd1234', roles: ['editor'] });
  await page.goto(admin);
  await skip(page).click();
  await openGuide(page).click();
  await expect(page.getByRole('heading', { name: 'Bạn có thể làm gì?' })).toBeVisible();
  await expect(skip(page)).toHaveCount(0);
});
