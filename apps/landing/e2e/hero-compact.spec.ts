import { expect, test } from '@playwright/test';
import { PORT_CO_APK, PORT_KHONG_APK } from '../playwright.config';

test.use({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });

for (const [name, port] of [['có APK', PORT_CO_APK], ['chưa có APK', PORT_KHONG_APK]] as const) {
  for (const [lang, path] of [['vi', '/'], ['en', '/en/']] as const) {
    test(`Trang đầu 320: thấy trọn Cu Tít và ba thao tác (${lang}, ${name})`, async ({ page }) => {
      await page.goto(`http://localhost:${port}${path}`);
      const cutit = page.locator('.scene-cutit:not([hidden])');
      await page.evaluate(() => document.fonts.ready);
      await cutit.evaluate((img: HTMLImageElement) => img.decode());
      await expect(cutit).toBeInViewport({ ratio: 0.95 });
      for (const selector of ['[data-cta=web]', '[data-cta=apk]', '[data-music]']) {
        const control = page.locator('.landing-copy').locator(selector);
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = await control.boundingBox();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    });
  }
}
