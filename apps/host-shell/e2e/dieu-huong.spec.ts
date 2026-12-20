import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

/** Dự án 1 đợt 2: 5 tab (có tab Cu Tít), chuyển hướng đường cũ, chuyển cảnh. */
const nav = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Điều hướng chính' });

test.describe('5 tab và điều hướng', () => {
  test('bấm đủ 5 tab, mỗi tab vẽ màn đúng và sáng đúng tab', async ({ page }) => {
    await page.goto('/');
    await expect(nav(page).getByRole('link')).toHaveCount(5);

    await nav(page).getByRole('link', { name: 'Luyện tập' }).click();
    await expect(page).toHaveURL(/\/luyen-tap-chung$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Luyện tập' })).toBeVisible();
    await expect(nav(page).getByRole('link', { name: 'Luyện tập' })).toHaveAttribute('aria-current', 'page');

    await nav(page).getByRole('link', { name: 'Bạn bè' }).click();
    await expect(page).toHaveURL(/\/ban-be$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Bạn bè' })).toBeVisible();

    await nav(page).getByRole('link', { name: 'Hồ sơ' }).click();
    await expect(page).toHaveURL(/\/ho-so$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Hồ sơ', exact: true })).toBeVisible();
    await expect(nav(page).getByRole('link', { name: 'Hồ sơ' })).toHaveAttribute('aria-current', 'page');

    await nav(page).getByRole('link', { name: 'Học', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
  });

  test('Phương ngữ, Xưng hô và Văn hóa sáng Luyện tập; chat Cu Tít giữ tab, nhập vai ẩn tab', async ({ page }) => {
    for (const path of ['/xung-ho', '/phuong-ngu']) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(nav(page).getByRole('link', { name: 'Luyện tập', exact: true })).toHaveAttribute('aria-current', 'page');
    }
    await page.goto('/van-hoa');
    await expect(page).toHaveURL(/\/van-hoa$/);
    await expect(nav(page).getByRole('link', { name: 'Luyện tập', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.goto('/hoi-thoai');
    await expect(nav(page).getByRole('link', { name: 'Cu Tít' })).toHaveAttribute('aria-current', 'page');
    await page.goto('/camera');
    await expect(page).toHaveURL(/\/hoi-thoai$/);
    await expect(nav(page).getByRole('link', { name: 'Cu Tít' })).toHaveAttribute('aria-current', 'page');
    await page.goto('/nhap-vai');
    await expect(nav(page)).toHaveCount(0);
    // Dự án 2 Task 8: thanh chế độ Cu Tít đã gỡ (màn chat tự có đầu màn)
    await expect(page.getByRole('navigation', { name: 'Chế độ với Cu Tít' })).toHaveCount(0);
  });

  test('vào bài học thì không có thanh tab', async ({ page }) => {
    await page.goto('/bai-hoc/u1l1');
    await expect(nav(page)).toHaveCount(0);
  });

  test('đường cũ chuyển hướng: /tuy-chinh → /cai-dat, /kham-pha → /luyen-tap-chung, /ho-so vẫn là Hồ sơ', async ({ page }) => {
    await page.goto('/tuy-chinh');
    await expect(page).toHaveURL(/\/cai-dat$/);
    await expect(nav(page).getByRole('link', { name: 'Hồ sơ' })).toHaveAttribute('aria-current', 'page');
    await page.goto('/kham-pha');
    await expect(page).toHaveURL(/\/luyen-tap-chung$/);
    await page.goto('/ho-so');
    await expect(page).toHaveURL(/\/ho-so$/);
  });

  test('người dùng cũ: giao diện tối đang lưu (becutit.theme) được giữ', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('becutit.theme', 'dark'));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});

test.describe('Tab Cu Tít (thay bong bóng)', () => {
  test('tab Cu Tít mở thẳng chat và giữ thanh tab', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Hỏi Bé Cu Tít' })).toHaveCount(0); // bong bóng đã thay bằng tab
    await nav(page).getByRole('link', { name: 'Cu Tít' }).click();
    await expect(page).toHaveURL(/\/hoi-thoai$/);
    await expect(nav(page).getByRole('link', { name: 'Cu Tít' })).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('Chuyển cảnh và giảm chuyển động', () => {
  test('công tắc giảm chuyển động gắn data-reduced-motion lên <html>', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('becutit.device', JSON.stringify({ state: { reducedMotion: true }, version: 1 }))
    );
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  });
});

test.describe('Trang công khai Xóa tài khoản', () => {
  test('mở /xoa-tai-khoan ở phiên mới: không tạo tài khoản khách, có chữ vi và link Quyền riêng tư', async ({ page }) => {
    const guestCalls: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/v1/auth/')) guestCalls.push(r.url());
    });
    await page.goto('/xoa-tai-khoan');
    await expect(page.getByRole('heading', { level: 1, name: 'Xóa tài khoản và dữ liệu' })).toBeVisible();
    await expect(page.locator('main')).toContainText('30 ngày');
    await expect(page.locator('main').getByRole('link', { name: 'Chính sách quyền riêng tư' })).toHaveAttribute('href', '/quyen-rieng-tu');
    // hàng đợi đồng bộ khởi động sau sự kiện load (setTimeout 0): chờ đủ lâu để một lần tạo khách (nếu có) kịp xảy ra
    await page.waitForTimeout(2500);
    expect(guestCalls, 'không được gọi /v1/auth/* khi chỉ mở trang này').toEqual([]);
  });

  test('en: trang hiện tiếng Anh khi trình duyệt là en-US', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: WELCOME_SEEN_STATE, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.goto('/xoa-tai-khoan');
    await expect(page.getByRole('heading', { level: 1, name: 'Delete your account and data' })).toBeVisible();
    await expect(page.locator('main')).toContainText('30 days');
    await ctx.close();
  });
});
