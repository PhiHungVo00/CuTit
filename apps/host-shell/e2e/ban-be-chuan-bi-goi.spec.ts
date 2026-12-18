import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

test('chuẩn bị gọi hiển thị ảnh được phép cùng tên, giữ vùng chạm và chưa xin quyền', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'tự đo cả 320/390/1280');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');
  test.setTimeout(120_000);
  const an = await socialLearner(browser, baseURL, 'An');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai Nguyễn');
    try {
      const { page } = an;
      await page.addInitScript(() => {
        Reflect.set(window, '__testPrepMediaCalls', 0);
        if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
          value: async () => {
            Reflect.set(window, '__testPrepMediaCalls', Number(Reflect.get(window, '__testPrepMediaCalls')) + 1);
            throw new DOMException('Quyền micro bị từ chối trong kiểm thử', 'NotAllowedError');
          }
        });
      });
      const callPosts: string[] = [];
      page.on('request', r => {
        if (r.method() === 'POST' && /\/v1\/calls(?:\/|$)/.test(new URL(r.url()).pathname)) callPosts.push(r.url());
      });
      await page.setViewportSize({ width: 320, height: 592 });
      // Không có thông tin người gọi thì một tiêu đề + biểu tượng trung tính, không tìm ảnh theo suy đoán.
      const legacy = '/goi/' + randomUUID();
      await page.goto(legacy + '?video=0&name=TenKhongTinCay&uid=' + randomUUID());
      await expect.poll(() => new URL(page.url()).search).toBe('?video=0');
      const stage = page.locator('.call-prep');
      await expect(stage.getByRole('heading', { name: 'Gọi thoại', exact: true })).toBeVisible();
      await expect(stage.locator('.chip')).toHaveCount(0);
      await expect(stage.locator('.av svg[aria-hidden="true"]')).toBeVisible();
      await expect(stage.getByText('TenKhongTinCay', { exact: true })).toHaveCount(0);
      await expect(stage.getByRole('button', { name: 'Vào cuộc gọi', exact: true })).toBeVisible();
      await stage.locator('button.stage-back').press('Enter');
      await expect(page).toHaveURL(/\/tin-nhan$/);

      const image = await readFile(new URL('../../../packages/ui/assets/cast/mai.webp', import.meta.url));
      const avatarHash = createHash('sha256').update(image).digest('hex');
      await socialRequest('/v1/me/avatar', 'PUT', mai.accessToken, { image: image.toString('base64') });
      const friend = await connectLearners(an, mai);
      const { id: cid } = await socialRequest<{ id: string }>('/v1/chat/conversations', 'POST', an.accessToken, { peerFriendshipId: friend.id });

      for (const lang of ['vi', 'en'] as const) {
        if (lang === 'en') {
          await page.goto('/cai-dat/ngon-ngu');
          await page.getByRole('radio', { name: 'English', exact: true }).check();
        }
        for (const [width, height] of [[320, 592], [390, 844], [1280, 800]] as const) {
          for (const video of [false, true]) {
            await page.setViewportSize({ width, height });
            await page.goto('/goi/moi?cid=' + cid + '&video=' + Number(video));
            await expect(stage.getByRole('heading', { name: 'Mai Nguyễn', exact: true })).toBeVisible();
            await expect(stage.locator('header .chip')).toHaveText(lang === 'vi' ? video ? 'Gọi video' : 'Gọi thoại' : video ? 'Video call' : 'Voice call');
            const picture = stage.locator('.av img');
            await expect(picture).toBeVisible();
            await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
            await expect(picture).toHaveAttribute('alt', '');
            // Đúng ảnh đã cấp quyền, không phải một ảnh hợp lệ bất kỳ.
            if (width === 320 && !video) {
              const loaded = await picture.evaluate(async (img: HTMLImageElement) => {
                const bytes = await (await fetch(img.src)).arrayBuffer();
                const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
                return Array.from(sha, n => n.toString(16).padStart(2, '0')).join('');
              });
              expect(loaded).toBe(avatarHash);
            }
            await page.evaluate(() => document.fonts.ready);
            const controls = await stage.locator('.stage-bar button').evaluateAll((buttons) =>
              buttons.map((button) => {
                const { width, height, left, right, top, bottom } = button.getBoundingClientRect();
                return { width, height, left, right, bottom, hit: button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)) };
              })
            );
            expect(controls).toHaveLength(2);
            for (const m of controls) {
              expect(m.width).toBeGreaterThanOrEqual(44);
              expect(m.height).toBeGreaterThanOrEqual(44);
              expect(m.left).toBeGreaterThanOrEqual(12);
              expect(m.right).toBeLessThanOrEqual(width - 12);
              expect(m.bottom).toBeLessThanOrEqual(height - 12);
              expect(m.hit).toBe(true);
            }
            expect(await page.evaluate(() => Reflect.get(window, '__testPrepMediaCalls'))).toBe(0);
          }
        }
      }
      // Người bạn đã được phép gọi nhưng chưa đặt ảnh: giữ tên, dùng đúng chữ cái đầu.
      await mai.page.setViewportSize({ width: 320, height: 592 });
      await mai.page.goto('/goi/moi?cid=' + cid + '&video=0');
      const initials = mai.page.locator('.call-prep');
      await expect(initials.getByRole('heading', { name: 'An', exact: true })).toBeVisible();
      await expect(initials.locator('.av')).toHaveText('A');
      await expect(initials.locator('.av img')).toHaveCount(0);

      // Cả nút đổi sang video và đường quay về tin nhắn vẫn hoạt động; chưa xin quyền.
      await page.setViewportSize({ width: 320, height: 592 });
      await page.goto('/goi/moi?cid=' + cid + '&video=0');
      await stage.getByRole('button', { name: 'Video call', exact: true }).press('Enter');
      await expect.poll(() => new URL(page.url()).searchParams.get('video')).toBe('1');
      await stage.getByRole('button', { name: 'Back to messages', exact: true }).first().press('Enter');
      await expect(page).toHaveURL(/\/tin-nhan$/);
      expect(await page.evaluate(() => Reflect.get(window, '__testPrepMediaCalls'))).toBe(0);
      expect(callPosts).toEqual([]);
      // Từ chối micro khi chủ động bấm vẫn vào đúng màn, không tạo cuộc gọi lỗi.
      await page.goto('/goi/moi?cid=' + cid + '&video=0');
      await stage.getByRole('button', { name: 'Start call', exact: true }).press('Enter');
      await expect(page.getByRole('heading', { name: 'No microphone access', exact: true })).toBeVisible();
      expect(await page.evaluate(() => Reflect.get(window, '__testPrepMediaCalls'))).toBe(1);
      expect(callPosts).toEqual([]);
    } finally {
      await mai.context.close();
    }
  } finally {
    await an.context.close();
  }
});
