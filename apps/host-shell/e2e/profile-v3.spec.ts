import { expect, test } from '@playwright/test';
import { socialLearner } from './ban-be-helpers';

const longName = 'Người Học Mẫu Cu Tít Họ Tên Dài 40 Ký Tự';

for (const member of [false, true]) {
  test(`Hồ sơ V3: ${member ? 'tài khoản' : 'khách'} đọc đủ danh tính, huy hiệu và XP ở 320/390 px (VI/EN)`, async ({ browser, page: guestPage, baseURL }, info) => {
    test.skip(info.project.name !== 'android-nho-320', 'ca bố cục tự đo 320 và 390 px');
    test.setTimeout(60_000);
    const learner = member ? await socialLearner(browser, baseURL, 'Bạn học thử', { declareAge: false }) : null;
    const page = learner?.page ?? guestPage;
    try {
      await page.setViewportSize({ width: 320, height: 760 });
      if (member) {
        expect(Array.from(longName)).toHaveLength(40);
        // Phản hồi giả để kiểm tên dài đã tồn tại; không thay giới hạn lưu tên.
        await page.route('**/v1/friends', route => route.fulfill({
          json: { displayName: longName, invite: null, maxFriends: 30, friends: [] }
        }));
      }
      await page.goto('/ho-so');

      for (const en of [false, true]) {
        if (en) {
          await page.goto('/cai-dat/ngon-ngu');
          await page.getByRole('radio', { name: 'English', exact: true }).check();
          await page.goto('/ho-so');
        }
        const identity = page.locator('.profile-meta');
        if (member) {
          await expect(identity.getByRole('heading')).toHaveText(longName);
        } else {
          await expect(identity.getByText(en ? 'Trying the app without an account' : 'Đang dùng thử, chưa có tài khoản')).toBeVisible();
        }
        const badges = page.getByRole('list', { name: en ? 'Badge collection' : 'Sổ huy hiệu' });
        const xp = page.getByRole('list', { name: en ? 'XP over the last 7 days' : 'XP trong 7 ngày qua' });
        await expect(badges.getByText(en ? 'Locked' : 'Còn khóa', { exact: true }).first()).toBeVisible();
        await expect(xp.getByRole('listitem')).toHaveCount(7);
        await page.evaluate(() => document.fonts.ready);

        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 760 });
          const result = await page.evaluate(() => {
            const insideText = (el: Element) => {
              const r = el.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(el);
              const lines = Array.from(range.getClientRects());
              if (lines.some(line => line.left < r.left - 1 || line.right > r.right + 1)) return false;
              // Baloo có hộp phông cao hơn dòng. Chỉ coi là cắt dọc nếu có khung thực sự cắt hình.
              for (let box: Element | null = el; box && box !== el.closest('.workspace'); box = box.parentElement) {
                if (!/hidden|clip/.test(getComputedStyle(box).overflowY)) continue;
                const bounds = box.getBoundingClientRect();
                if (lines.some(line => line.top < bounds.top - 1 || line.bottom > bounds.bottom + 1)) return false;
              }
              return true;
            };
            const house = document.querySelector('.profile-meadow')!.getBoundingClientRect();
            const name = document.querySelector('#profile-name')!;
            const status = name.parentElement!.querySelector('p')!;
            const gap = house.left - Math.max(name.getBoundingClientRect().right, status.getBoundingClientRect().right);
            const xs = Array.from(document.querySelectorAll('.profile-xp b, .profile-xp time'));
            const states = Array.from(document.querySelectorAll('.profile-badge-strip small'));
            const texts = [...xs, ...states];
            const viewport = document.querySelector('.profile-badge-strip')!.getBoundingClientRect();
            const partialBadges = states.some(el => {
              const r = el.getBoundingClientRect();
              return (r.left < viewport.left - 1 && r.right > viewport.left + 1)
                || (r.left < viewport.right - 1 && r.right > viewport.right + 1);
            });
            return {
              partialBadges,
              houseWidth: house.width, gap,
              minFont: Math.min(...texts.map(el => parseFloat(getComputedStyle(el).fontSize))),
              identityClips: [name, status].filter(el => !insideText(el)).map(el => el.textContent),
              labelClips: texts.filter(el => {
                if (states.includes(el)) return !insideText(el);
                const range = document.createRange();
                range.selectNodeContents(el);
                const cell = el.parentElement!.getBoundingClientRect();
                return Array.from(range.getClientRects()).some(p => p.left < cell.left - 1 || p.right > cell.right + 1);
              }).map(el => el.textContent),
              pageWidth: document.documentElement.scrollWidth
            };
          });
          expect(result.houseWidth).toBeGreaterThan(24);
          expect(result.gap).toBeGreaterThanOrEqual(4);
          expect(result.minFont).toBeGreaterThanOrEqual(12);
          expect(result.identityClips, `${width}px / ${en ? "EN" : "VI"}`).toEqual([]);
          expect(result.labelClips, `${width}px / ${en ? "EN" : "VI"}`).toEqual([]);
          expect(result.pageWidth).toBe(width);
          if (width === 320) expect(result.partialBadges).toBe(false);
        }
      }
    } finally {
      await learner?.context.close();
    }
  });
}
