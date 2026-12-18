import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

const ROUTES = [
  ['/cai-dat', 'dial-control'],
  ['/gop-y', 'letter-note'],
  ['/gop-y/cua-toi', 'letter-note'],
  ['/tien-do', 'letter-note'],
  ['/phat-am', 'tone-staff'],
  ['/phong-thanh', 'tone-staff'],
  ['/nhap-vai', 'market'],
  ['/van-hoa', 'village'],
  ['/on-tap', 'card-book'],
  ['/quyen-rieng-tu', 'card-book'],
  ['/xoa-tai-khoan', 'card-book']
];

// Ở màn rộng nhìn thấy cả tem lẫn ảnh đầu thẻ. Giữ đúng một hình minh họa, không thay H1 hoặc nút.
for (const locale of ['vi-VN', 'en-US']) {
  test(`Một biểu tượng trang trí mỗi màn, ${locale}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, locale, viewport: { width: 1280, height: 800 }, storageState: WELCOME_SEEN_STATE });
    try {
      const page = await context.newPage();
      for (const [path, icon] of ROUTES) {
        await page.goto(path);
        const main = page.locator('main');
        const selector = `use[href="#cu-${icon}-prop"]`;
        await expect(main.locator('h1')).toBeVisible();
        await expect(main.locator(`:is(.app-head,#view-head,.mock-hero,.inset-head) ${selector}`), path).toHaveCount(1, { timeout: 1600 });
      }
    } finally {
      await context.close();
    }
  });
}
