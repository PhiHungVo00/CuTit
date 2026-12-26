import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { hasTabStudyBar } from '../src/shell/navMap';

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 }
];

const PATHS = [
  '/', '/luyen-tap-chung', '/ho-so', '/cai-dat', '/ban-be',
  '/tin-nhan', '/hoi-thoai', '/tien-do', '/xung-ho', '/van-hoa'
];

for (const viewport of VIEWPORTS) {
  for (const path of PATHS) {
    test(`${viewport.width}×${viewport.height} ${path}`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.setViewportSize(viewport);
      await page.goto(path);

      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expect(main.locator('.screen-fallback, [aria-busy="true"]')).toHaveCount(0);
      if (path === '/') await expect(main.locator('#current-mission')).toBeVisible();
      await expect(main.getByRole('heading', { name: 'Đang tải…', exact: true })).toHaveCount(0);
      if (hasTabStudyBar(path)) await expect(main.locator('.tab-study a')).toBeVisible();
      if (viewport.width >= 811 && path !== '/hoi-thoai') {
        await expect(page.locator('.ctx-host aside')).toBeVisible();
      }
      await expect(page).toHaveURL((url) => url.pathname === path);
      await page.evaluate(() => document.fonts.ready);

      const name = path === '/' ? 'hoc' : path.slice(1);
      const screenshot = fileURLToPath(new URL(`../shots/khung/${viewport.width}/${name}.png`, import.meta.url));
      await page.screenshot({ path: screenshot, animations: 'disabled' });

      const { scrollWidth, clientWidth } = await page.evaluate(() => {
        const root = document.documentElement;
        return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
      });
      expect.soft(scrollWidth, 'Chiều rộng nội dung vượt khung trang').toBeLessThanOrEqual(clientWidth + 1);
      expect.soft(pageErrors, 'Lỗi JavaScript chưa được xử lý').toEqual([]);
    });
  }
}
