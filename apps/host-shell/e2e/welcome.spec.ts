import { expect, test } from '@playwright/test';

/** Màn chào lần đầu: người mới chọn Đăng nhập / Tạo tài khoản, hoặc học thử bằng khách (kiểu game). */
test.describe('Màn chào lần đầu', () => {
  // Máy mới hoàn toàn: KHÔNG có cờ đã chọn mà cấu hình chung đặt sẵn
  test.use({ storageState: { cookies: [], origins: [] } });

  test('học thử bằng khách: đóng, vẫn học được, mở lại không hiện nữa', async ({ page }) => {
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: 'Chào bạn mới!' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Đăng nhập' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Tạo tài khoản' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Học thử, chưa cần tài khoản' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Chào bạn!' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Chào bạn!' })).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByRole('dialog', { name: 'Chào bạn mới!' })).toHaveCount(0);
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
    expect(await page.evaluate(() => localStorage.getItem('becutit.welcome'))).toBe('1');
  });
});
