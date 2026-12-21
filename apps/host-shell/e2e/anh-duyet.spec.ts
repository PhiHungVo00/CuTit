import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * Ảnh để chủ dự án duyệt thay đổi giao diện trước khi gộp. Chỉ chạy khi đặt E2E_SHOTS=<thư mục> (CI đặt ở pixel-7).
 * E2E_SHOT_PATHS: các đường dẫn cách nhau bởi dấu phẩy; bỏ trống thì chụp các màn chính.
 * Ảnh không so với mốc nào: chỉ để người xem.
 */
const SHOTS = process.env.E2E_SHOTS;
const PATHS = (process.env.E2E_SHOT_PATHS || '/,/luyen-tap-chung,/xung-ho,/on-tap,/ho-so')
  .split(',')
  .map((p) => p.trim())
  .filter((p) => p.startsWith('/'));

test('ảnh các màn để duyệt giao diện', async ({ page }, info) => {
  test.skip(!SHOTS || info.project.name !== 'pixel-7', 'chỉ chụp khi đặt E2E_SHOTS, ở pixel-7');
  test.setTimeout(30_000 + PATHS.length * 15_000);
  mkdirSync(SHOTS!, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
  });
  for (const [i, path] of PATHS.entries()) {
    await page.goto(path);
    await expect(page.locator('main h1').first(), `${path} phải hiện tiêu đề`).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const name = `${String(i + 1).padStart(2, '0')}-${path === '/' ? 'hoc' : path.slice(1).replace(/[^a-z0-9-]+/g, '-')}`;
    await page.screenshot({ path: join(SHOTS!, `${name}.png`), fullPage: true, animations: 'disabled' });
  }
});
