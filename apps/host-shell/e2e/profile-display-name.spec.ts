import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signInSocialLearner, socialRequest } from './ban-be-helpers';
import { WELCOME_SEEN_STATE } from './welcome-state';

test.beforeEach(({}, info) => test.skip(info.project.name !== 'pixel-7', 'mỗi ca tự đo 320 và desktop'));
const path = '/ho-so/ten-hien-thi';
const field = 'Tên hiển thị cho bạn bè';

test('Hồ sơ đặt tên mới và đổi tên; Bạn bè chỉ đọc, vẫn dùng được khi tắt chat', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const handle = 'ten.' + randomBytes(5).toString('hex');
  const auth = await socialRequest<{ accessToken: string }>('/v1/auth/register', 'POST', undefined, {
    username: handle, password: 'mat-khau-e2e-9x'
  });
  const context = await browser.newContext({ baseURL, storageState: WELCOME_SEEN_STATE, locale: 'vi-VN', viewport: { width: 320, height: 640 } });
  try {
    const page = await context.newPage();
    await signInSocialLearner(page, handle);
    const main = page.locator('main');
    await page.goto('/ban-be');
    await expect(main.getByRole('button', { name: 'Đổi tên', exact: true })).toHaveCount(0);
    const link = main.getByRole('link', { name: 'Mở Hồ sơ để đặt tên' });
    await expect(link).toHaveAttribute('href', path);
    await link.click();
    await expect(page).toHaveURL(/\/ho-so\/ten-hien-thi$/);
    await expect(page.locator('.tabbar a[aria-current=page]')).toHaveAttribute('href', '/ho-so');
    const input = main.getByLabel(field);
    await expect(input).toHaveValue('');
    await input.fill('ten@example.net');
    await main.getByRole('button', { name: 'Lưu tên' }).click();
    await expect(main.getByRole('alert')).toContainText('Tên chưa hợp lệ');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await input.fill('   Tít An   ');
    await main.getByRole('button', { name: 'Lưu tên' }).click();
    await expect(page).toHaveURL(/\/ban-be$/);
    await expect(main.getByRole('heading', { name: 'Bạn là: Tít An' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Mở Hồ sơ để đặt tên' })).toHaveCount(0);
    await expect(main.getByRole('link', { name: 'Tìm bạn và lời mời' })).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 850 });
    await page.locator('.tabbar a[href="/ho-so"]').click();
    const rename = main.getByRole('link', { name: 'Tên hiển thị', exact: true });
    await expect(rename).toHaveAttribute('href', path);
    await rename.click();
    await expect(input).toHaveValue('Tít An');
    await input.fill('Không lưu');
    await main.getByRole('link', { name: 'Quay lại', exact: true }).click();
    await expect(page).toHaveURL(/\/ho-so$/);
    await rename.click();
    await expect(input).toHaveValue('Tít An');
    await input.fill('An Tít');
    await main.getByRole('button', { name: 'Lưu tên' }).click();
    await expect(page).toHaveURL(/\/ho-so$/);
    await expect(main.getByRole('status').filter({ hasText: 'Đã lưu tên hiển thị.' })).toBeVisible();
    const profile = await socialRequest<{ displayName: string }>('/v1/friends', 'GET', auth.accessToken);
    expect(profile.displayName).toBe('An Tít');
    await page.goto('/ban-be');
    await expect(main.getByRole('heading', { name: 'Bạn là: An Tít' })).toBeVisible();
  } finally { await context.close(); }
});

test('người mới ở Tin nhắn được chỉ đến đúng Hồ sơ để đặt tên; @handle tách riêng', async ({ browser, baseURL }) => {
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'ca này chỉ dùng khi bản test bật chat');
  test.setTimeout(60_000);
  const handle = 'ten.' + randomBytes(5).toString('hex');
  const { accessToken } = await socialRequest<{ accessToken: string }>('/v1/auth/register', 'POST', undefined, {
    username: handle, password: 'mat-khau-e2e-9x'
  });
  await socialRequest('/v1/me/age', 'PUT', accessToken, { birthYear: 1990 });
  const context = await browser.newContext({ baseURL, storageState: WELCOME_SEEN_STATE, locale: 'vi-VN' });
  try {
    const page = await context.newPage();
    await signInSocialLearner(page, handle);
    await page.goto('/tin-nhan');
    const editHandle = page.locator('#handle');
    await editHandle.fill(handle);
    await page.locator('main').getByRole('button', { name: 'Lưu tên' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Hãy đặt tên hiển thị trong Hồ sơ trước.' })).toBeVisible();
    await page.getByRole('link', { name: 'Mở Hồ sơ để đặt tên' }).click();
    await expect(page).toHaveURL(/\/ho-so\/ten-hien-thi$/);
    await page.getByLabel(field).fill('Bạn Mới');
    await page.locator('main').getByRole('button', { name: 'Lưu tên' }).click();
    await expect(page).toHaveURL(/\/tin-nhan$/);
    await expect(editHandle).toBeVisible();
    await editHandle.fill(handle);
    await page.locator('main').getByRole('button', { name: 'Lưu tên' }).click();
    await expect(page.locator('main').getByRole('heading', { name: 'Tin nhắn', exact: true, level: 1 })).toBeVisible();
  } finally { await context.close(); }
});
