import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';
import { WELCOME_SEEN_STATE } from './welcome-state';

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const anyFlagOn =
  process.env.VITE_CHAT_ENABLED === 'true' && (
    process.env.VITE_FRIEND_CHALLENGES_ENABLED === 'true' ||
    process.env.VITE_PRIVATE_EVENTS_ENABLED === 'true' ||
    process.env.VITE_DILIGENCE_ENABLED === 'true'
  );

test.describe('Màn Thi đua (/thi-dua)', () => {
  test.use({ storageState: WELCOME_SEEN_STATE });

  test('vào từ Bạn bè và Hồ sơ; 320px không tràn ngang, vùng chạm ≥44px và đạt a11y', async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'pixel-7', 'tự đo 320px trong cùng ca');
    test.setTimeout(90_000);
    const learner = await socialLearner(browser, baseURL, 'Lan');
    try {
      const page = learner.page;
      const calls: string[] = [];
      page.on('request', (req) => calls.push(req.url()));

      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto('/ban-be');
      const fromFriends = page.getByRole('link', { name: 'Thi đua' });
      await expect(fromFriends).toHaveAttribute('href', '/thi-dua');
      await fromFriends.click();
      await expect(page).toHaveURL(/\/thi-dua$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Thi đua' })).toBeVisible();
      await expect(page.locator('main h1')).toHaveCount(1);

      if (!anyFlagOn) {
        await expect(page.getByRole('heading', { name: 'Thi đua tạm đóng' })).toBeVisible();
        expect(calls.filter((u) => /\/v1\/(friend-challenges|private-events|diligence)/.test(u))).toEqual([]);
      } else {
        await expect(page.getByRole('heading', { name: 'Chưa có bạn để thi đua' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Tìm và kết bạn' }).first()).toHaveAttribute('href', '/ban-be/tim');
      }

      const controls = page.locator('main').getByRole('link').or(page.locator('main').getByRole('button'));
      const sizes = await controls.evaluateAll((items) =>
        items
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => {
            const { width, height } = el.getBoundingClientRect();
            return Math.min(width, height);
          })
      );
      if (sizes.length > 0) expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

      const { violations } = await new AxeBuilder({ page }).include('main').withTags(tags).analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

      await page.goto('/ho-so');
      const fromProfile = page.getByRole('link', { name: /Thi đua/ });
      await expect(fromProfile).toHaveAttribute('href', '/thi-dua');
      await fromProfile.click();
      await expect(page).toHaveURL(/\/thi-dua$/);
    } finally {
      await learner.context.close();
    }
  });

  test('bản tiếng Anh hiển thị đúng và có lối mở từ Hướng dẫn sử dụng', async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'pixel-7');
    const context = await browser.newContext({
      baseURL,
      locale: 'en-US',
      storageState: WELCOME_SEEN_STATE,
      viewport: { width: 390, height: 844 }
    });
    try {
      const page = await context.newPage();
      await page.goto('/huong-dan');
      await page.getByRole('searchbox', { name: 'Quick search' }).fill('compete');
      await page.locator('.guide-inset summary').filter({ hasText: /^Compete with friends$/ }).click();
      const open = page.getByRole('link', { name: 'Open · Compete with friends', exact: true });
      await expect(open).toHaveAttribute('href', '/thi-dua');
      await open.click();
      await expect(page).toHaveURL(/\/thi-dua$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Compete' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    } finally {
      await context.close();
    }
  });

  test('có bạn và bật cờ thử thách: hiện khối Thử thách từ vựng kèm câu cách chơi', async ({ browser, baseURL }, info) => {
    test.skip(
      info.project.name !== 'pixel-7' ||
      process.env.VITE_CHAT_ENABLED !== 'true' ||
      process.env.VITE_FRIEND_CHALLENGES_ENABLED !== 'true' ||
      process.env.FRIEND_CHALLENGES_ENABLED !== 'true',
      'cần bật VITE_CHAT_ENABLED, VITE_FRIEND_CHALLENGES_ENABLED và FRIEND_CHALLENGES_ENABLED'
    );
    test.setTimeout(90_000);
    const lan = await socialLearner(browser, baseURL, 'Lan');
    try {
      const mai = await socialLearner(browser, baseURL, 'Mai');
      try {
        await connectLearners(lan, mai);
        await lan.page.goto('/thi-dua');
        await expect(lan.page.getByTestId('compete-challenge')).toBeVisible();
        await expect(lan.page.getByRole('region', { name: 'Thử thách từ vựng' })).toBeVisible();
      } finally {
        await mai.context.close();
      }
    } finally {
      await lan.context.close();
    }
  });
});
