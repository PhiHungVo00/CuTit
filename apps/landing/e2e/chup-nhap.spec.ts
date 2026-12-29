import { test } from '@playwright/test';
test('chụp', async ({ page }, info) => {
  test.setTimeout(90_000);
  for (const [name, path] of [['vi', '/'], ['en', '/en/'], ['apk', '/tai-apk/']] as const)
    for (const width of [390, 1366]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('http://localhost:4191' + path);
      await page.waitForTimeout(500);
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < h; y += 500) { await page.evaluate((v) => scrollTo(0, v), y); await page.waitForTimeout(80); }
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `shots/${info.project.name}-${name}-${width}.png`, fullPage: true, animations: 'disabled', scale: 'css' });
    }
});
