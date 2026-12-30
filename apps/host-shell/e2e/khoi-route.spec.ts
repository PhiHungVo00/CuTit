import { expect, test } from '@playwright/test';

test('liên kết camera cũ và các đường dự phòng vẫn có màn dùng được', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  const camera = await page.goto('/camera');
  expect(camera?.ok()).toBe(true);
  await expect(page).toHaveURL(/\/hoi-thoai$/);
  await expect(page.getByRole('heading', { name: 'Nói chuyện với Bé Cu Tít' })).toBeVisible();

  if (process.env.VITE_CHAT_ENABLED === 'true') {
    const reserved = await page.goto('/tin-nhan/moi/duong-du-phong');
    expect(reserved?.ok()).toBe(true);
    await expect(page.getByRole('heading', { name: 'Sắp có', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Về trang học' }).click();
    await expect(page).toHaveURL(/\/$/);
  }

  const missing = await page.goto('/duong-khong-co-trong-ung-dung');
  expect(missing?.ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ })).toBeVisible();
  expect(errors).toEqual([]);
});
