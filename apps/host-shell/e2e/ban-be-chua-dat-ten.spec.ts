import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { sendChatText, socialLearner, socialRequest } from './ban-be-helpers';

const SHOTS = process.env.E2E_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `nhan-tin-${name}.png`), animations: 'disabled' });
}

/** Kết bạn bằng mã mời rồi nhắn tin, khi một người chưa đặt tên bạn bè (chủ dự án gặp ngày 29/12/2026). */
test('kết bạn bằng mã, người kia chưa đặt tên bạn bè: báo rõ, đặt xong thì gửi và nhận được', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'một cỡ màn là đủ');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần fixture Host bật chat');
  test.setTimeout(120_000);
  const an = await socialLearner(browser, baseURL, 'An');
  const binh = await socialLearner(browser, baseURL, 'Bình', { setHandle: false });
  try {
    const { code } = await socialRequest<{ code: string }>('/v1/friends/invite', 'POST', an.accessToken);
    await socialRequest('/v1/friends/accept', 'POST', binh.accessToken, { code });

    await an.page.goto('/ban-be');
    await an.page.getByRole('link', { name: 'Nhắn tin với Bình' }).click();
    await expect(an.page.getByRole('heading', { name: 'Chưa nhắn tin được với bạn này' })).toBeVisible({ timeout: 15_000 });
    await expect(an.page.getByText(/Nhờ bạn ấy vào Bạn bè, bấm Nhắn tin/)).toBeVisible();
    await shot(an.page, '1-nguoi-gui');

    await binh.page.goto('/ban-be');
    await expect(binh.page.getByRole('region', { name: 'Bạn và An' })).toBeVisible({ timeout: 15_000 });
    await expect(binh.page.getByRole('link', { name: 'Bật nhắn tin' })).toHaveAttribute('href', '/tin-nhan');
    await shot(binh.page, '2-nguoi-nhan-man-ban-be');

    await binh.page.getByRole('link', { name: 'Nhắn tin với An' }).click();
    await expect(binh.page.getByLabel('@tên để tìm kiếm')).toBeVisible({ timeout: 15_000 });
    await shot(binh.page, '3-nguoi-nhan-dat-ten');
    await binh.page.getByRole('button', { name: 'Lưu tên' }).click();
    await expect(binh.page.getByRole('textbox', { name: 'Nhập tin nhắn…' })).toBeVisible({ timeout: 15_000 });

    // người gửi vẫn đứng ở màn báo: bấm Thử lại là vào được, không phải quay ra
    await an.page.getByRole('button', { name: 'Thử lại' }).click();
    await sendChatText(an.page, 'Chào Bình!');
    await expect(binh.page.getByText('Chào Bình!')).toBeVisible({ timeout: 15_000 });
    await binh.page.goto('/ban-be');
    await expect(binh.page.getByRole('region', { name: 'Bạn và An' })).toBeVisible({ timeout: 15_000 });
    await expect(binh.page.getByRole('link', { name: 'Bật nhắn tin' })).toHaveCount(0);
  } finally {
    await an.context.close();
    await binh.context.close();
  }
});
