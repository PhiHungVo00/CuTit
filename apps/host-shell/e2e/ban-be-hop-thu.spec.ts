import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

test('hộp thư có tin đưa cuộc trò chuyện lên đầu và giữ đủ điều khiển', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'ca này tự đo 320, 390 và 1280');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần fixture Host bật chat');
  test.setTimeout(120_000);
  const an = await socialLearner(browser, baseURL, 'An');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      const { page } = an;
      await page.setViewportSize({ width: 320, height: 592 });
      await page.goto('/tin-nhan');
      await expect(page.getByRole('heading', { name: 'Tin nhắn của bạn', exact: true })).toBeVisible();
      await expect(page.locator('.mock-hero img')).toBeVisible();
      await expect(page.locator('.app-head .eyebrow')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Tạo nhóm', exact: true })).toHaveAttribute('href', '/tin-nhan/moi');
      await expect(page.getByRole('link', { name: 'Thêm bạn', exact: true })).toHaveAttribute('href', '/ban-be/tim');
      const friend = await connectLearners(an, mai);
      const { id: cid } = await socialRequest<{ id: string }>('/v1/chat/conversations', 'POST', an.accessToken, { peerFriendshipId: friend.id });

      for (const lang of ['vi', 'en'] as const) {
        if (lang === 'en') {
          await page.goto('/cai-dat/ngon-ngu');
          await page.getByRole('radio', { name: 'English', exact: true }).check();
        }
        const [title, group, add, requests] = lang === 'vi'
          ? ['Tin nhắn', 'Tạo nhóm', 'Thêm bạn', 'Lời mời kết bạn']
          : ['Messages', 'Create group', 'Add a friend', 'Friend requests'];
        const first = page.getByRole('list', { name: title }).getByRole('link', { name: /Mai/ });
        for (const [width, height] of [[320, 592], [390, 844], [1280, 800]] as const) {
          await page.setViewportSize({ width, height });
          await page.goto('/tin-nhan');
          await expect(first).toBeVisible();
          await expect(page.locator('.mock-hero')).toHaveCount(0);
          await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
          await expect(page.getByRole('link', { name: group, exact: true })).toHaveAttribute('href', '/tin-nhan/moi');
          await expect(page.getByRole('link', { name: add, exact: true })).toHaveAttribute('href', '/ban-be/tim');
          await expect(page.getByRole('link', { name: requests, exact: true })).toHaveAttribute('href', '/ban-be/tim');
          await expect(page.locator('[data-chat-push="ask"]')).toHaveCount(1);
          const kicker = page.locator('.app-head .eyebrow');
          if (width <= 390) await expect(kicker).toBeHidden();
          else await expect(kicker).toBeVisible();

          await page.evaluate(() => document.fonts.ready);
          const box = await first.boundingBox();
          if (!box) throw Error('Không thấy cuộc trò chuyện đầu');
          const navTop = await page.locator('nav[aria-label]').last().evaluate((e) => e.getBoundingClientRect().top);
          expect(box.y + box.height).toBeLessThan(height - 20);
          if (navTop > height * 0.6) expect(box.y + box.height).toBeLessThan(navTop);
          const message = 'Học cùng nhé ' + randomUUID().slice(0, 6);
          await socialRequest('/v1/chat/conversations/' + cid + '/messages', 'POST', mai.accessToken, { clientMsgId: randomUUID(), kind: 'text', body: message });
          await expect(first).toContainText(message);
          expect(Math.abs((await first.evaluate((e) => e.getBoundingClientRect().top)) - box.y)).toBeLessThanOrEqual(1);
        }

        await page.setViewportSize({ width: 320, height: 480 });
        await page.addStyleTag({ content: 'html{font-size:125%!important}' });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await first.click();
        await expect(page).toHaveURL(new RegExp('/tin-nhan/' + cid + '$'));
      }
    } finally {
      await mai.context.close();
    }
  } finally {
    await an.context.close();
  }
});
