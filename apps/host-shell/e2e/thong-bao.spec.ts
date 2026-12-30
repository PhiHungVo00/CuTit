import { expect, test } from '@playwright/test';
import { GATEWAY_PORT } from '../playwright.config';

test.use({ serviceWorkers: 'block' });

test('chuông, số chưa đọc và đích thông báo ở 320 px và desktop', async ({ context, page, request }, testInfo) => {
  const guest = await request.post(`http://localhost:${GATEWAY_PORT}/v1/auth/guest`);
  expect(guest.ok()).toBe(true);
  const { userId, refreshToken, recoveryCode } = await guest.json();
  await page.addInitScript((session) => {
    if (!localStorage.getItem('becutit.auth')) localStorage.setItem('becutit.auth', JSON.stringify(session));
  }, { userId, refreshToken, recoveryCode, kind: 'guest' });

  await page.route('**/v1/me/profile-notices', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/v1/friends/requests', (route) => route.fulfill({ json: { requests: [] } }));
  await page.route('**/v1/feedback/mine', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/announcements', (route) => route.fulfill({
    json: { items: [{
      id: '677d6d75-6cc6-4865-8b21-308d78d5f82a',
      titleVi: 'Bài luyện mới', bodyVi: 'Bạn có thể mở bài luyện ngay.',
      titleEn: 'New practice', bodyEn: 'Open the new practice activity.',
      targetPath: '/luyen-tap-chung', sentAt: '2026-12-30T00:00:00Z'
    }] }
  }));

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const bell = page.getByRole('link', { name: /^Thông báo/ });
  await expect(bell).toHaveAccessibleName(/Thông báo.*1 chưa đọc/, { timeout: 15_000 });
  const bellBox = (await bell.boundingBox())!;
  expect(bellBox.width).toBeGreaterThanOrEqual(44);
  expect(bellBox.height).toBeGreaterThanOrEqual(44);
  await bell.click();
  await expect(page).toHaveURL(/\/thong-bao$/);
  await expect(page.getByRole('heading', { name: 'Thông báo' })).toBeVisible();
  const announcement = page.getByRole('link', { name: /Bài luyện mới/ });
  await expect(announcement).toBeVisible();
  expect((await announcement.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if (testInfo.project.name === 'android-nho-320') await page.screenshot({ path: testInfo.outputPath('thong-bao-320.png') });

  await announcement.click();
  await expect(page).toHaveURL(/\/luyen-tap-chung$/);
  await bell.click();
  await expect(announcement).toBeVisible();
  await expect(announcement).not.toContainText('Chưa đọc');

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.tabs-host .rail')).toBeVisible();
  await expect(page.locator('.shell-main')).toBeVisible();
  await expect(page.locator('.ctx-host .context')).toBeVisible();
  const rail = (await page.locator('.rail').boundingBox())!;
  const main = (await page.locator('.shell-main').boundingBox())!;
  const side = (await page.locator('.context').boundingBox())!;
  expect(rail.x + rail.width).toBeLessThanOrEqual(main.x);
  expect(main.x + main.width).toBeLessThanOrEqual(side.x);
  if (testInfo.project.name === 'android-nho-320') await page.screenshot({ path: testInfo.outputPath('thong-bao-desktop.png') });
  await announcement.click();
  await expect(bell).toBeVisible();
  await expect(bell).toHaveAccessibleName('Thông báo');
  await bell.click();
  await context.setOffline(true);
  await expect(page.getByText('Kết nối mạng để xem thông báo.')).toBeVisible();
});
