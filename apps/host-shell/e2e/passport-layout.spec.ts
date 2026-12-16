import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

for (const locale of ['vi-VN', 'en-US']) {
  test(`Hộ chiếu 320: một tiêu đề, quên mật khẩu không khuất dưới thanh tab (${locale})`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL, locale, storageState: WELCOME_SEEN_STATE,
      viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true
    });
    try {
      const page = await context.newPage();
      await page.goto('/dang-nhap');
      const main = page.getByRole('main');
      const forgot = main.getByRole('button', { name: locale === 'vi-VN' ? 'Quên mật khẩu?' : 'Forgot password?' });
      await expect(forgot).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(forgot).toBeInViewport({ ratio: 1 });
      await expect(main.locator('h1, h2')).toHaveCount(1);
      await forgot.tap();
      await expect(main.locator('h1')).toHaveText(locale === 'vi-VN' ? 'Quên mật khẩu' : 'Forgot password');
      await page.goto('/gop-y/cua-toi');
      const title = locale === 'vi-VN' ? 'Góp ý của tôi' : 'My feedback';
      await expect(main.locator('h1')).toHaveText(title);
      await expect(main.getByRole('heading', { name: title, exact: true })).toHaveCount(1);
      await expect(main.locator('.app-head img')).toBeVisible();
      await main.locator('a[href="/gop-y"]').first().tap();
      await expect(page).toHaveURL(/\/gop-y$/);
    } finally {
      await context.close();
    }
  });
}
