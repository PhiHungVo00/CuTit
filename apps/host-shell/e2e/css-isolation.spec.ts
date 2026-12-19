import { expect, test, type Page } from '@playwright/test';
import { openChapters, openMore } from './path-sheets';

/**
 * Hồi quy CSS: `cu-social.css` (nạp lười khi mở Bạn bè/Cài đặt) từng đặt `.cu .panel{display:grid;…}` và
 * `.cu .panel>*{margin:0}` cho MỌI `.panel`, làm hộp thoại Chương/Thêm của Học nhảy lên góc trên-trái và
 * thẻ `.route-mock` của Văn hóa tràn ngang trên điện thoại.
 */
const nav = (page: Page) => page.getByRole('navigation', { name: 'Điều hướng chính' });

test('CSS Bạn bè không rò sang Học (Chương/Thêm) và Văn hóa khi đổi tab không tải lại', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'pixel-7', 'chỉ kiểm tra ở pixel-7');
  await page.addInitScript(() => {
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
    localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
      preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: true }
    } }));
  });

  // Bắt đầu ở Học để path.css nạp trước, rồi mở /ban-be bằng thanh tab (nạp cu-social.css sau) — đúng thứ tự
  // gây lỗi thật; từ /ban-be quay lại Học bằng thanh tab, không tải lại trang.
  await page.goto('/');
  await expect(page.locator('.ct-path')).toBeVisible();
  await page.evaluate(() => Reflect.set(window, '__noReload', true));

  await nav(page).getByRole('link', { name: 'Bạn bè', exact: true }).click();
  await expect(page).toHaveURL(/\/ban-be$/);
  await expect(page.locator('main').getByRole('heading', { level: 1, name: 'Bạn bè' })).toBeVisible();

  await nav(page).getByRole('link', { name: 'Học', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.ct-path')).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__noReload')), 'đổi tab phải không tải lại trang').toBe(true);

  const viewport = page.viewportSize()!;
  for (const open of [openChapters, openMore]) {
    const dialog = await open(page);
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x, 'hộp thoại không được dính mép trái').toBeGreaterThan(0);
    expect(box!.y, 'hộp thoại phải nằm ở nửa dưới màn').toBeGreaterThanOrEqual(viewport.height / 2);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  // Điều hướng nội bộ không tải lại trang (cùng cách app đi theo deep link).
  await page.evaluate(() => {
    window.history.pushState(null, '', '/van-hoa');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/\/van-hoa$/);
  await expect(page.locator('.route-mock').first()).toBeVisible();
  const { width, clientWidth } = await page.evaluate(() => {
    const el = document.querySelector('.route-mock')!;
    return { width: el.getBoundingClientRect().width, clientWidth: document.documentElement.clientWidth };
  });
  expect(width, 'thẻ .route-mock không rộng hơn khung nhìn').toBeLessThanOrEqual(clientWidth);
  expect(await page.evaluate(() => Reflect.get(window, '__noReload')), 'điều hướng pushState phải không tải lại trang').toBe(true);
});
