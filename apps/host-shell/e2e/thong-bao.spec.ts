import { expect, test } from '@playwright/test';
import { GATEWAY_PORT } from '../playwright.config';

test.use({ serviceWorkers: 'block' });

test('chuông, số chưa đọc, thẻ màu theo loại, lọc và đích thông báo ở 320 px và desktop', async ({ context, page, request }, testInfo) => {
  const guest = await request.post(`http://localhost:${GATEWAY_PORT}/v1/auth/guest`);
  expect(guest.ok()).toBe(true);
  const { userId, refreshToken, recoveryCode } = await guest.json();
  await page.addInitScript((session) => {
    if (!localStorage.getItem('becutit.auth')) localStorage.setItem('becutit.auth', JSON.stringify(session));
  }, { userId, refreshToken, recoveryCode, kind: 'guest' });

  await page.route('**/v1/me/profile-notices', (route) => route.fulfill({
    json: { items: [{
      id: '11111111-1111-4111-8111-111111111111',
      target: 'avatar',
      kind: 'change',
      reason: 'other',
      createdAt: '2026-12-29T08:00:00.000Z'
    }] }
  }));
  await page.route('**/v1/friends/requests', (route) => route.fulfill({
    json: { requests: [{
      id: '22222222-2222-4222-8222-222222222222',
      from: { displayName: 'Lan' },
      createdAt: '2026-12-30T01:00:00.000Z'
    }] }
  }));
  await page.route('**/v1/feedback/mine', (route) => route.fulfill({
    json: { items: [{
      id: '33333333-3333-4333-8333-333333333333',
      kind: 'bug',
      body: 'Báo lỗi nút bấm hơi nhỏ.',
      status: 'done',
      unread: false,
      createdAt: '2026-12-28T06:00:00.000Z',
      files: [],
      events: [{ at: '2026-12-28T10:00:00.000Z', status: 'done', message: 'Cu Tít đã sửa xong lỗi này.' }]
    }] }
  }));
  await page.route('**/v1/announcements', (route) => route.fulfill({
    json: { items: [{
      id: '677d6d75-6cc6-4865-8b21-308d78d5f82a',
      titleVi: 'Bài luyện mới', bodyVi: 'Bạn có thể mở bài luyện ngay.',
      titleEn: 'New practice', bodyEn: 'Open the new practice activity.',
      targetPath: '/luyen-tap-chung', sentAt: '2026-12-30T00:00:00.000Z'
    }] }
  }));

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const bell = page.getByRole('link', { name: /^Thông báo/ });
  await expect(bell).toHaveAccessibleName(/Thông báo.*3 chưa đọc/, { timeout: 15_000 });
  const bellBox = (await bell.boundingBox())!;
  expect(bellBox.width).toBeGreaterThanOrEqual(44);
  expect(bellBox.height).toBeGreaterThanOrEqual(44);
  if (testInfo.project.name === 'android-nho-320') await page.screenshot({ path: testInfo.outputPath('chuong-320.png') });

  await bell.click();
  await expect(page).toHaveURL(/\/thong-bao$/);
  await expect(page.getByRole('heading', { name: 'Thông báo' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Mới/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Đã xem/ })).toBeVisible();
  const announcement = page.getByRole('link', { name: /Bài luyện mới/ });
  await expect(announcement).toBeVisible();
  await expect(announcement).toContainText('Mở ngay');
  await expect(page.getByRole('link', { name: /Lan gửi lời mời/ })).toContainText('Xem lời mời');
  await expect(page.getByRole('link', { name: /ảnh đại diện/ })).toContainText('Đổi ảnh');
  await expect(page.getByRole('link', { name: /Góp ý của bạn đã được trả lời/ })).toContainText('Xem trả lời');
  expect((await announcement.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if (testInfo.project.name === 'android-nho-320') await page.screenshot({ path: testInfo.outputPath('thong-bao-320.png') });

  // Kiểm tra lọc chip
  const chipFriend = page.getByRole('button', { name: /Kết bạn/ });
  expect((await chipFriend.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await chipFriend.click();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: /Tất cả/ }).click();
  await expect(page.getByRole('listitem')).toHaveCount(4);

  // Mở bản tin rồi quay lại: bản tin chuyển sang nhóm Đã xem
  await announcement.click();
  await expect(page).toHaveURL(/\/luyen-tap-chung$/);
  await bell.click();
  await expect(announcement).toBeVisible();
  await expect(announcement).not.toContainText('Chưa đọc');

  // Kiểm tra bố cục desktop 3 cột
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

  // Đánh dấu đã xem hết
  const markAll = page.getByRole('button', { name: 'Đánh dấu đã xem' });
  expect((await markAll.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await markAll.click();
  await expect(page.getByText('Đã xem hết rồi!')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Mới/ })).toHaveCount(0);

  // Giảm chuyển động: dot và shimmer tắt animation
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const animState = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.cu-notif-card, .cu-notif-stat-dot'));
    return els.every((el) => getComputedStyle(el).animationName === 'none');
  });
  expect(animState).toBe(true);

  await context.setOffline(true);
  await expect(page.getByText('Kết nối mạng để xem thông báo.')).toBeVisible();
});

test('trạng thái trống vui có nút hành động', async ({ page, request }, testInfo) => {
  const guest = await request.post(`http://localhost:${GATEWAY_PORT}/v1/auth/guest`);
  expect(guest.ok()).toBe(true);
  const { userId, refreshToken, recoveryCode } = await guest.json();
  await page.addInitScript((session) => {
    if (!localStorage.getItem('becutit.auth')) localStorage.setItem('becutit.auth', JSON.stringify(session));
  }, { userId, refreshToken, recoveryCode, kind: 'guest' });

  await page.route('**/v1/me/profile-notices', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/friends/requests', (route) => route.fulfill({ json: { requests: [] } }));
  await page.route('**/v1/feedback/mine', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/announcements', (route) => route.fulfill({ json: { items: [] } }));

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/thong-bao');
  await expect(page.getByText('Bạn chưa có thông báo nào.')).toBeVisible();
  const cta = page.getByRole('link', { name: 'Học bài ngay' });
  await expect(cta).toBeVisible();
  expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if (testInfo.project.name === 'android-nho-320') await page.screenshot({ path: testInfo.outputPath('thong-bao-empty-320.png') });
});
