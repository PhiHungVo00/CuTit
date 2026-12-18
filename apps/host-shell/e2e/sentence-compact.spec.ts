import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

for (const locale of ['vi-VN', 'en-US']) {
  test(`Ghép câu 320: thấy và chọn được từ ngay (${locale})`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL, locale, storageState: WELCOME_SEEN_STATE,
      viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true
    });
    try {
      const page = await context.newPage();
      await page.goto('/ghep-cau');
      const h1 = page.getByRole('heading', { level: 1 });
      await expect(h1).toBeVisible();
      const vi = locale === 'vi-VN';
      const bank = page.getByRole('group', { name: vi ? 'Các từ để ghép' : 'Words to use' });
      await expect(bank.getByRole('button')).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
      const cta = page.locator('.sb-screen .thumb-bar .cta');
      await expect(cta).toBeDisabled();
      await expect(cta).toBeInViewport({ ratio: 0.999 });
      const buttonBox = await cta.boundingBox();
      const mainBox = await page.locator('main').boundingBox();
      expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(mainBox!.y + mainBox!.height);
      expect(buttonBox!.height).toBeGreaterThanOrEqual(44);
      expect(await page.locator('main').evaluate((e) => e.scrollTop)).toBe(0);
      for (const word of await bank.getByRole('button').all()) {
        await expect(word).toBeInViewport({ ratio: 0.98 });
        const box = await word.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      const first = bank.getByRole('button', { name: 'Tôi', exact: true });
      await first.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('group', { name: vi ? 'Câu của bạn' : 'Your sentence' }).getByRole('button')).toHaveText('Tôi');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      const issues = (await new AxeBuilder({ page }).analyze()).violations;
      expect(issues.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
