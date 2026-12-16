import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

const widths = [320, 390, 1280];

test('hai nút ở hộp thư không đè tiêu đề Tin nhắn, không mất chỗ chạm hoặc focus', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'đã thử cả 320/390/1280 với một cặp tài khoản');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');
  test.setTimeout(90_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      const { page } = lan;
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto('/tin-nhan');
      const head = page.locator('.app-head').filter({ has: page.getByRole('heading', { name: 'Tin nhắn', exact: true }) });
      await expect(head).toBeVisible();
      // Inbox trống giữ hai thao tác ở thẻ mời, không lặp lại trên đầu.
      await expect(page.getByRole('link', { name: 'Tạo nhóm', exact: true })).toBeVisible();
      await expect(head.getByRole('link', { name: 'Tạo nhóm', exact: true })).toHaveCount(0);
      const friend = await connectLearners(lan, mai);
      await socialRequest('/v1/chat/conversations', 'POST', lan.accessToken, { peerFriendshipId: friend.id });

      for (const lang of ['vi', 'en'] as const) {
        if (lang === 'en') {
          await page.goto('/cai-dat/ngon-ngu');
          await page.getByRole('radio', { name: 'English', exact: true }).check();
        }
        const names = lang === 'vi' ? ['Tin nhắn', 'Tạo nhóm', 'Thêm bạn'] : ['Messages', 'Create group', 'Add a friend'];
        for (const width of widths) {
          await page.setViewportSize({ width, height: width === 320 ? 640 : 820 });
          await page.goto('/tin-nhan');
          const heading = page.getByRole('heading', { name: names[0], level: 1, exact: true });
          const header = page.locator('.app-head').filter({ has: heading });
          const group = header.getByRole('link', { name: names[1], exact: true });
          const add = header.getByRole('link', { name: names[2], exact: true });
          await expect(group).toHaveAttribute('href', '/tin-nhan/moi');
          await expect(add).toHaveAttribute('href', '/ban-be/tim');
          await page.evaluate(() => document.fonts.ready);
          const issues = await header.evaluate((header) => {
            const h = header.querySelector('h1')!;
            const title = document.createRange();
            title.selectNodeContents(h);
            const H = header.getBoundingClientRect();
            const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            const inside = (r: DOMRect) => r.left >= H.left - 1 && r.right <= H.right + 1 && r.top >= H.top - 1 && r.bottom <= H.bottom + 1;
            const titleRects = Array.from(title.getClientRects());
            const links = Array.from(header.querySelectorAll<HTMLAnchorElement>('a'));
            const issues: string[] = [];
            if (titleRects.some((r) => !inside(r))) issues.push('title out of header');
            if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('page overflow');
            links.forEach((link, i) => {
              const r = link.getBoundingClientRect();
              if (!inside(r) || r.width < 44 || r.height < 44) issues.push('target out of bounds or below 44px');
              if (titleRects.some((t) => overlaps(t, r))) issues.push('title overlaps link');
              if (links.slice(i + 1).some((other) => overlaps(r, other.getBoundingClientRect()))) issues.push('links overlap');
              if (!link.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) issues.push('target obscured');
            });
            return issues;
          });
          expect(issues, lang + ' ' + width + 'px').toEqual([]);
          await group.focus();
          await page.keyboard.press('Tab');
          await expect(add).toBeFocused();
          expect(await add.evaluate((link) => getComputedStyle(link).outlineStyle)).toBe('solid');
        }
        const header = page.locator('.app-head').filter({ has: page.getByRole('heading', { name: names[0], exact: true }) });
        await header.getByRole('link', { name: names[1], exact: true }).click();
        await expect(page).toHaveURL(/\/tin-nhan\/moi$/);
        await page.goto('/tin-nhan');
        await header.getByRole('link', { name: names[2], exact: true }).click();
        await expect(page).toHaveURL(/\/ban-be\/tim$/);
      }
    } finally {
      await mai.context.close();
    }
  } finally {
    await lan.context.close();
  }
});
