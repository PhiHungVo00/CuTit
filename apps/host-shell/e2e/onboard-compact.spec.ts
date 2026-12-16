import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

for (const locale of ['vi-VN', 'en-US']) {
  test(`Làm quen 320: thấy nút Tiếp và chọn mục tiêu bằng bàn phím (${locale})`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL, locale, storageState: WELCOME_SEEN_STATE,
      viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true
    });
    try {
      const page = await context.newPage();
      const vi = locale === 'vi-VN';
      await page.goto('/bat-dau');
      const next = page.getByRole('button', { name: vi ? 'Tiếp →' : 'Next →', exact: true });
      await expect(next).toBeDisabled();
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('main')?.scrollTo(0, 0); });
      await expect(next).toBeInViewport({ ratio: 0.98 });
      expect((await next.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      for (const goal of ['daily', 'work', 'family', 'travel']) {
        const radio = page.locator(`input[name="goal"][value="${goal}"]`);
        await radio.focus();
        await page.keyboard.press('Space');
        await expect(radio).toBeChecked();
        await expect(next).toBeInViewport({ ratio: 0.98 });
      }
      const daily = page.locator('label').filter({ has: page.locator('input[name="goal"][value="daily"]') });
      await daily.locator('b').tap();
      await expect(daily.locator('input')).toBeChecked();
      await expect(next).toBeInViewport({ ratio: 0.98 });
      await next.tap();
      await expect(page.locator('input[name="lang"][value="en"]')).toHaveCount(1);
      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
      await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      const issues = (await new AxeBuilder({ page }).analyze()).violations;
      expect(issues.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
