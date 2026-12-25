import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { solveFirstIntroLesson } from './lesson-helpers';

/** S4.1–S4.3: tải dữ liệu của tôi, màn tài khoản bị khóa, Điều khoản, tình trạng dịch vụ. Gateway thật; riêng 403 khóa thì giả. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

async function guestAccount(page: Page) {
  await page.goto('/cai-dat/tai-khoan');
  const create = page.getByRole('button', { name: 'Tạo tài khoản và mã khôi phục ngay' });
  const code = page.getByTestId('recovery-code');
  await expect(create.or(code)).toBeVisible();
  if (await create.isVisible()) await create.click();
  await expect(code).toBeVisible({ timeout: 15_000 });
}

test('tải dữ liệu của tôi: tệp chỉ có dữ liệu của chính máy này', async ({ page }) => {
  await guestAccount(page);
  await page.goto('/cai-dat/quyen-rieng-tu');
  const [download, response] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForResponse((r) => r.url().endsWith('/v1/me/export')),
    page.getByRole('button', { name: 'Tải dữ liệu của tôi' }).click()
  ]);
  expect(response.status()).toBe(200);
  expect(download.suggestedFilename()).toMatch(/^becutit-du-lieu-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await readFile((await download.path())!, 'utf8');
  expect(file).toBe(await response.text());
  expect(() => JSON.parse(file)).not.toThrow();
  await expect(page.getByText('Đã tải tệp.', { exact: false })).toBeVisible();
  await noOverflow(page);
});

test('bị khóa: có báo, có màn riêng, đăng xuất vẫn giữ tiến độ trên máy', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).click();
  await solveFirstIntroLesson(page);
  await page.getByRole('link', { name: 'Về lộ trình' }).click();
  const xp = (await page.getByTestId('xp').textContent())!;
  expect(Number(xp.replace(/\D/g, ''))).toBeGreaterThan(0);
  await guestAccount(page);
  await page.route('**/v1/sync', (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': new URL(page.url()).origin },
      body: JSON.stringify({ error: 'account_locked' })
    })
  );
  // Đang học mà bị khóa: hộp thoại nhảy ra, bấm Xem tới màn riêng
  await page.goto('/');
  const notice = page.getByRole('dialog', { name: 'Tài khoản đang bị khóa' });
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await noOverflow(page);
  await notice.getByRole('button', { name: 'Xem' }).click();
  await expect(page).toHaveURL(/\/tai-khoan-bi-khoa$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tài khoản đang bị khóa');
  await page.getByRole('button', { name: 'Kiểm tra lại' }).click();
  await expect(page.getByText('Tài khoản vẫn đang bị khóa.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tải dữ liệu của tôi' })).toBeVisible();
  await noOverflow(page);

  await page.getByRole('button', { name: 'Đăng xuất, giữ tiến độ trên máy' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('xp')).toHaveText(xp);
});

test('điều khoản và tình trạng dịch vụ: mở từ Trợ giúp, không tràn ngang', async ({ page }) => {
  await page.goto('/tro-giup');
  await page.getByRole('link', { name: 'Điều khoản sử dụng' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Điều khoản sử dụng');
  await noOverflow(page);
  await page.goto('/tinh-trang');
  await expect(page.locator('dd')).toHaveText(['Hoạt động', 'Hoạt động', 'Hoạt động']);
  await noOverflow(page);
});
