import { expect, test } from '@playwright/test';

test('máy thật: trang chủ hiện, không lỗi trang, không tràn ngang', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();

  const { scrollW, clientW } = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth
  }));
  expect(scrollW, 'không được tràn ngang').toBeLessThanOrEqual(clientW + 1);
  expect(pageErrors, 'không có lỗi trang').toEqual([]);
});
