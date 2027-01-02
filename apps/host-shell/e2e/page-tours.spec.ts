import { expect, test } from '@playwright/test';

test.describe('Mở app lần đầu bằng liên kết đến Luyện tập', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('tour tự mở ở lần khởi động đầu và xem lại đúng một lần từ Hướng dẫn', async ({ page }) => {
    await page.goto('/luyen-tap-chung');
    const tour = page.locator('dialog.learner-spotlight[data-tour-id="luyen-tap-chung"]');
    await expect(tour.getByText('Bước 1 / 3')).toBeVisible();
    await expect(tour.locator('.spotlight-hole')).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(tour.getByText('Bước 1 / 3')).toBeVisible();
    await tour.getByRole('button', { name: 'Bỏ qua' }).click();
    await expect(tour).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('becutit.tour.luyen-tap-chung'))).toBe('1');
    await page.reload();
    await expect(page.locator('[data-tour="practice-review"]')).toBeVisible();
    await expect(tour).toHaveCount(0);

    await page.goto('/huong-dan');
    await page.getByRole('searchbox').fill('chon cach luyen tap');
    await page.getByRole('link', { name: 'Chọn cách luyện tập', exact: true }).click();
    await expect(page).toHaveURL(/\/luyen-tap-chung$/);
    await expect(tour.getByText('Bước 1 / 3')).toBeVisible();
    await tour.getByRole('button', { name: 'Tiếp', exact: true }).click();
    await expect(tour.getByText('Bước 2 / 3')).toBeVisible();
    const feature = page.locator('[data-tour="phat-am"]');
    const hole = tour.locator('.spotlight-hole');
    const featureBox = await feature.boundingBox(), holeBox = await hole.boundingBox();
    expect(featureBox).toBeTruthy();
    expect(holeBox).toBeTruthy();
    expect(holeBox!.y).toBeLessThanOrEqual(featureBox!.y + 2);
    await page.goBack();
    await expect(page).toHaveURL(/\/huong-dan$/);
    await expect(tour).toHaveCount(0);
    await page.goForward();
    await expect(page).toHaveURL(/\/luyen-tap-chung$/);
    await expect(tour).toHaveCount(0);
  });
});

test('Bài học không có đích hướng dẫn thì không ghi cờ đã xem', async ({ page }) => {
  await page.goto('/huong-dan');
  await page.evaluate(() => localStorage.removeItem('becutit.tour.bai-hoc'));
  await page.goto('/bai-hoc/khong-co-bai-nay');
  await expect(page.locator('main a[href="/"]')).toBeVisible();
  await expect(page.locator('dialog[data-tour-id="bai-hoc"]')).toHaveCount(0);
  await expect(page.locator('dialog.learner-spotlight[open]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('becutit.tour.bai-hoc'))).toBeNull();
});

test('bài đang làm dở không mở tour khi tải lại', async ({ page }) => {
  await page.goto('/bai-hoc/u0al1');
  await expect(page.locator('[data-tour="lesson-activity"]')).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  const firstAnswer = page.getByRole('group', { name: 'Lựa chọn' }).getByRole('button').first();
  await firstAnswer.click();
  await page.getByRole('button', { name: 'Tiếp →', exact: true }).click();

  await page.evaluate(() => localStorage.removeItem('becutit.tour.bai-hoc'));
  await page.reload();
  await expect(page.locator('.lesson-paper')).toBeVisible();
  await expect(page.locator('dialog[data-tour-id="bai-hoc"]')).toHaveCount(0);
  await expect(page.locator('[data-tour="lesson-activity"]')).toHaveCount(0);
  await expect(page.locator('dialog.learner-spotlight[open]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('becutit.tour.bai-hoc'))).toBeNull();
});
