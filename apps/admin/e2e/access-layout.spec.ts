import { test, expect } from '@playwright/test';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';

test('đăng nhập quản trị: vừa màn 320, đổi ngôn ngữ và dùng được bàn phím', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route(`http://localhost:${GATEWAY_PORT}/**`, route => route.fulfill({
    status: 401,
    headers: { 'access-control-allow-origin': `http://localhost:${ADMIN_PORT}`, 'access-control-allow-credentials': 'true' },
    json: { error: 'unauthorized' },
  }));
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  const next = page.locator('form button[type=submit]');
  const language = page.getByRole('button', { name: 'English' });
  await expect(next).toBeVisible();
  for (const code of ['vi', 'en']) {
    if (code === 'en') await language.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(code === 'vi' ? 'Đăng nhập & xác thực' : 'Sign-in & verification');
    await expect(page.locator('ol li[aria-current=step]')).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    await expect(next).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
  await page.getByRole('button', { name: 'Tiếng Việt' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('input[autocomplete=username]')).toBeFocused();
  await page.keyboard.type('test-user');
  await page.keyboard.press('Tab');
  await expect(page.locator('input[type=password]')).toBeFocused();
  await page.keyboard.type('test-only');
  await page.setViewportSize({ width: 320, height: 320 });
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await expect(next).toBeInViewport();
});
