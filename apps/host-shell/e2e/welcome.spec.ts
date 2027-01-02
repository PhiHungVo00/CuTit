import { expect, test } from '@playwright/test';

/** Màn chào lần đầu: người mới chọn Đăng nhập / Tạo tài khoản, hoặc học thử bằng khách (kiểu game). */
test.describe('Màn chào lần đầu', () => {
  // Máy mới hoàn toàn: KHÔNG có cờ đã chọn mà cấu hình chung đặt sẵn
  test.use({ storageState: { cookies: [], origins: [] } });

  test('học thử bằng khách: tự mở hướng dẫn, bỏ qua rồi mở app lần hai', async ({ page }) => {
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: 'Chào bạn mới!' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Đăng nhập' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Tạo tài khoản' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Học thử, chưa cần tài khoản' }).click();
    await expect(dialog).toBeHidden();
    const tour = page.locator('dialog.learner-spotlight');
    await expect(tour.getByText('Bước 1 / 8')).toBeVisible();
    await expect(page.locator('.bubble-intro')).toHaveCount(0);
    await tour.getByRole('button', { name: 'Bỏ qua' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Chào bạn!' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Chào bạn!' })).toBeVisible();
    await expect(page.locator('.bubble-intro')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Chào bạn mới!' })).toHaveCount(0);
    await expect(tour).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('becutit.learner-tour'))).toBe('1');
    await page.getByRole('navigation').getByRole('link', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('link', { name: 'Trợ giúp & góp ý' }).click();
    await expect(tour).toHaveCount(0);
    await page.getByRole('link', { name: 'Xem lại giới thiệu' }).click();
    await expect(tour.getByText('Bước 1 / 8')).toBeVisible();
  });

  test('đăng ký từ màn chào: Hồ sơ, Bạn bè và Học không tự mở tour, kể cả trong tab mới', async ({ page, context }) => {
    await page.goto('/');
    await page.getByRole('dialog', { name: 'Chào bạn mới!' }).getByRole('button', { name: 'Tạo tài khoản' }).click();
    await page.getByLabel('Tên đăng nhập').fill(`tour.${Date.now()}`);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Mat-khau-e2e-tour-9z');
    await page.locator('form').getByRole('button', { name: 'Tạo tài khoản' }).click();
    await page.getByLabel('Tôi đã lưu mã').check();
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await expect(page).toHaveURL(/\/ho-so$/);
    const tour = page.locator('dialog.learner-spotlight');
    await expect(page.getByRole('link', { name: 'Trợ giúp & góp ý' })).toBeVisible();
    await expect(tour).toHaveCount(0);
    await page.getByRole('navigation').getByRole('link', { name: 'Học', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Chào bạn!' })).toBeVisible();
    await expect(tour).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Chào bạn!' })).toBeVisible();
    await expect(page.locator('.welcome-sheet[aria-labelledby="welcome-title"]')).toHaveCount(0);
    await expect(tour).toHaveCount(0);
    const newTab = await context.newPage();
    await newTab.goto('/ban-be');
    await expect(newTab.locator('[data-tour="friends-find"]')).toBeVisible();
    await expect(newTab.locator('dialog.learner-spotlight')).toHaveCount(0);
  });

  test('Tạo tài khoản: sang màn đăng nhập, mở sẵn tab đăng ký', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('dialog', { name: 'Chào bạn mới!' }).getByRole('button', { name: 'Tạo tài khoản' }).click();
    await expect(page).toHaveURL(/\/dang-nhap\?tab=dang-ky$/);
    await expect(page.getByRole('button', { name: 'Tạo tài khoản', pressed: true })).toBeVisible();
  });

  test('phím Esc = học thử bằng khách', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'Chào bạn mới!' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Chào bạn mới!' })).toBeHidden();
    await expect(page.locator('dialog.learner-spotlight').getByRole('button', { name: 'Bỏ qua' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('becutit.welcome'))).toBe('1');
  });
});
