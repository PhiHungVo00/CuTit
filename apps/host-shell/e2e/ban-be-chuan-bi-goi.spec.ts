import { randomUUID } from 'node:crypto';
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
            Reflect.set(window, '__testPrepMediaCalls', 1);
            throw new Error('không được xin quyền khi chưa bấm');
          }
        });
      });
      const callPosts: string[] = [];
      page.on('request', r => {
        if (r.method() === 'POST' && /\/v1\/calls(?:\/|$)/.test(new URL(r.url()).pathname)) callPosts.push(r.url());
      });
      await page.setViewportSize({ width: 320, height: 592 });
      // Không có thông tin người gọi thì một tiêu đề + biểu tượng trung tính, không tìm ảnh theo suy đoán.
      await page.goto('/goi/' + randomUUID());
      const stage = page.locator('.call-prep');
      await expect(stage.getByRole('heading', { name: 'Gọi thoại', exact: true })).toBeVisible();
      await expect(stage.locator('.chip')).toHaveCount(0);
      await expect(stage.locator('.av svg[aria-hidden="true"]')).toBeVisible();

      const image = await readFile(new URL('../../../packages/ui/assets/cast/mai.webp', import.meta.url));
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
      expect(callPosts).toEqual([]);
    } finally {
      await mai.context.close();
    }
  } finally {
    await an.context.close();
  }
});
