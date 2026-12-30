import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

test('Bạn bè sở hữu hộp thư; giữ link cũ, tìm cục bộ và Hồ sơ', async ({ browser, baseURL }, info) => {
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'Bản chat tắt có kiểm thử tại SocialRoute.test.');
  test.setTimeout(60_000);
  const an = await socialLearner(browser, baseURL, 'An');
  try {
    const mai = await socialLearner(browser, baseURL, 'Đỗ Mai');
    try {
      const pair = await connectLearners(an, mai);
      const dm = await socialRequest<{ id: string }>('/v1/chat/conversations', 'POST', an.accessToken, { peerFriendshipId: pair.id });
      const message = 'Luyện thanh hỏi nha.';
      await socialRequest('/v1/chat/conversations/'+dm.id+'/messages', 'POST', mai.accessToken, { clientMsgId: randomUUID(), kind: 'text', body: message });
      const { page } = an;
      const main = page.locator('main');
      const active = page.locator('.tabbar a[aria-current=page]');
      await page.setViewportSize({ width: info.project.name === 'android-nho-320' ? 320 : 390, height: 700 });
      await page.goto('/ban-be');
      const entry = main.getByRole('link', { name: /Tin nhắn/i }).filter({ has: page.locator('svg') });
      await expect(entry).toHaveAttribute('href', '/tin-nhan');
      await expect(entry.locator('.dot')).toBeVisible({ timeout: 15_000 });
      await expect(main.getByRole('link', { name: 'Tìm bạn và lời mời' })).toHaveAttribute('href', '/ban-be/tim');
      await entry.click();
      await expect(active).toHaveAttribute('href', '/ban-be');
      const search = main.getByRole('searchbox');
      await search.fill('do mai');
      const rows = main.getByRole('list', { name: 'Tin nhắn' });
      const conversation = rows.getByRole('link', { name: /Đỗ Mai/ });
      await expect(conversation).toContainText(message);
      await search.fill('không có cuộc nào');
      await expect(main.getByRole('status').filter({ hasText: 'Không thấy hội thoại' })).toBeVisible();
      await search.press('Escape');
      await expect(search).toHaveValue('');
      await expect(search).toBeFocused();
      await main.getByRole('link', { name: 'Quay lại', exact: true }).click();
      await expect(page).toHaveURL(/\/ban-be$/);
      await page.locator('.tabbar a[href="/ho-so"]').click();
      await expect(main.locator('a[href="/tin-nhan"]')).toHaveCount(0);
      await expect(main.locator('a[href="/cai-dat"]').first()).toBeVisible();
      await page.goto('/tin-nhan/'+dm.id);
      await expect(page.locator('.tabbar')).toHaveCount(0);
      await expect(main.getByText(message, { exact: true })).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 860 });
      await expect(active).toHaveAttribute('href', '/ban-be');
    } finally {
      await mai.context.close();
    }
  } finally {
    await an.context.close();
  }
});

test('tiêu đề, nút Tạo nhóm và Thêm bạn không đè nhau; vẫn dùng bàn phím', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7' || process.env.VITE_CHAT_ENABLED !== 'true', 'tự đo ba chiều rộng với cùng bản chat');
  test.setTimeout(90_000);
  const { page, context } = await socialLearner(browser, baseURL, 'Lan');
  try {
    for (const [lang, title, create, add] of [
      ['vi', 'Tin nhắn', 'Tạo nhóm', 'Thêm bạn'],
      ['en', 'Messages', 'Create group', 'Add a friend']
    ]) {
      if (lang === 'en') {
        await page.goto('/cai-dat/ngon-ngu');
        await page.getByRole('radio', { name: 'English', exact: true }).check();
      }
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 860 });
        await page.goto('/tin-nhan');
        const heading = page.getByRole('heading', { name: title, level: 1, exact: true });
        await expect(heading).toBeVisible();
        const toolbar = page.locator('.inbox-actions');
        const group = toolbar.getByRole('link', { name: create, exact: true });
        const find = toolbar.getByRole('link', { name: add, exact: true });
        await expect(group).toHaveAttribute('href', '/tin-nhan/moi');
        await expect(find).toHaveAttribute('href', '/ban-be/tim');
        await page.evaluate(() => document.fonts.ready);
        const errors = await toolbar.evaluate((bar) => {
          const h = bar.closest('main')?.querySelector('h1');
          if (!h) return ['missing heading'];
          const title = document.createRange();
          title.selectNodeContents(h);
          const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          const titleRects = [...title.getClientRects()];
          const links = [...bar.querySelectorAll('a')];
          const errors: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('page overflow');
          for (const [i, link] of links.entries()) {
            const r = link.getBoundingClientRect();
            if (r.width < 44 || r.height < 44 || r.left < 0 || r.right > innerWidth) errors.push('target out of bounds or too small');
            if (titleRects.some((t) => overlaps(r, t))) errors.push('title overlaps link');
            if (links.slice(i + 1).some((other) => overlaps(r, other.getBoundingClientRect()))) errors.push('links overlap');
            if (!link.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) errors.push('target obscured');
          }
          return errors;
        });
        expect(errors, lang + ' ' + width + 'px').toEqual([]);
        await group.focus();
        await page.keyboard.press('Tab');
        await expect(find).toBeFocused();
        expect(await find.evaluate((link) => getComputedStyle(link).outlineStyle)).toBe('solid');
      }
      await page.getByRole('link', { name: create, exact: true }).click();
      await expect(page).toHaveURL(/\/tin-nhan\/moi$/);
      await page.goto('/tin-nhan');
      await page.locator('.inbox-actions').getByRole('link', { name: add, exact: true }).click();
      await expect(page).toHaveURL(/\/ban-be\/tim$/);
    }
  } finally {
    await context.close();
  }
});
