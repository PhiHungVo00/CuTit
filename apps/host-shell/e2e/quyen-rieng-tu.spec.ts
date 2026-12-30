import { expect, test, type Locator } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

// Kiểm cả các dòng phía dưới màn hình: thẻ cha cắt phần vượt khung nên chỉ đo độ rộng trang là chưa đủ.
async function expectListsToFit(main: Locator) {
  await expect(main.locator('ul[aria-labelledby="pv-aiTitle"] li').first()).toBeVisible();
  const overflowing = await main.locator('details ul').evaluateAll(async (lists) => {
    await document.fonts.ready;
    return lists.filter((ul) => ul.scrollWidth > ul.clientWidth + 1).map((ul) => ul.getAttribute('aria-labelledby'));
  });
  expect(overflowing).toEqual([]);
}

// Dự án 2 Task 8: chính sách quyền riêng tư theo nhà cung cấp AI + thanh chế độ Cu Tít đã gỡ
test.describe('Quyền riêng tư và khung Cu Tít', () => {
  test('vi: liệt kê Google (Gemini), Groq, OpenRouter, loại dữ liệu và việc có thể dùng cải thiện dịch vụ', async ({ page }) => {
    await page.goto('/quyen-rieng-tu');
    const main = page.locator('main');
    for (const s of ['Google (Gemini)', 'Groq', 'OpenRouter', 'khung hình', 'giọng nói', 'cải thiện dịch vụ']) await expect(main).toContainText(s);
    await expect(main).toContainText('phvformail@gmail.com');
    await expect(main).toContainText('30 ngày');
    await expect(main).not.toContainText('[Cần điền');
    await expectListsToFit(main);
  });

  test('en: lists the providers and data types', async ({ browser, viewport }) => {
    const ctx = await browser.newContext({ storageState: WELCOME_SEEN_STATE, locale: 'en-US', viewport });
    const page = await ctx.newPage();
    await page.goto('/quyen-rieng-tu');
    const main = page.locator('main');
    for (const s of ['Google (Gemini)', 'Groq', 'OpenRouter', 'video-call frames', 'improve their services']) await expect(main).toContainText(s);
    await expectListsToFit(main);
    await ctx.close();
  });

  test('màn chat không còn thanh chế độ Chat · Nhập vai · Gọi thoại · Camera', async ({ page }) => {
    await page.goto('/hoi-thoai');
    await expect(page.getByRole('navigation', { name: 'Chế độ với Cu Tít' })).toHaveCount(0);
    await expect(page.locator('.mode-bar, .mode-tabs')).toHaveCount(0);
  });

  test('Nhập vai có nút quay lại; link cũ Camera mở chat và bộ chọn ảnh', async ({ page }) => {
    await page.goto('/nhap-vai');
    await expect(page.getByRole('button', { name: 'Quay lại' }).first()).toBeVisible();
    await page.goto('/camera');
    await expect(page).toHaveURL(/\/hoi-thoai$/);
    await page.getByRole('button', { name: 'Thêm tiện ích' }).click();
    await expect(page.getByRole('button', { name: 'Chụp ảnh gửi Cu Tít', exact: true })).toBeVisible();
  });
});
