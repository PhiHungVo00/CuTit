import { expect, test } from '@playwright/test';

test('Camera từ vựng: thấy hai lối vào và đọc được lựa chọn trước khi cấp quyền', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => document.createElement('canvas').captureStream(1);
  });
  await page.goto('/camera');
  await expect(page).toHaveURL(/\/hoi-thoai$/);
  await page.getByRole('button', { name: 'Thêm tiện ích' }).click();
  await page.getByRole('group', { name: 'Lối tắt trò chuyện' }).getByRole('button', { name: 'Học từ trong ảnh' }).click();
  const open = page.getByRole('button', { name: 'Mở camera' });
  const pick = page.getByRole('button', { name: 'Chọn ảnh có sẵn' });
  await expect(open).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Không cuộn: khung trống trước đây chiếm hết chiều cao trên laptop.
  for (const size of [page.viewportSize()!, { width: 1280, height: 720 }]) {
    await page.setViewportSize(size);
    await expect(open).toBeInViewport({ ratio: 1 });
    await expect(pick).toBeInViewport({ ratio: 1 });
  }
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Ảnh của bạn đi đâu?' });
  await expect(dialog).toBeFocused();
  const cancel = dialog.getByRole('button', { name: 'Để sau' });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Đồng ý, tiếp tục' })).toBeInViewport({ ratio: 1 });
  await cancel.click();
  await expect(open).toBeFocused();
  await expect(page.locator('video')).toHaveCount(0);

  // Khi người học đồng ý, vẫn nhìn thấy nút chụp và tắt ngay dưới khung 4:3.
  await open.click();
  await dialog.getByRole('button', { name: 'Đồng ý, tiếp tục' }).click();
  await expect(page.getByRole('button', { name: 'Chụp', exact: true })).toBeInViewport({ ratio: 1 });
  const off = page.getByRole('button', { name: 'Tắt camera' });
  await expect(off).toBeInViewport({ ratio: 1 });
  await off.click();
  await expect(open).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Camera từ vựng' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Thêm tiện ích' })).toBeFocused();
});
