import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const tour = (page: Page) => page.locator('dialog.learner-spotlight');
const holeFor = async (page: Page, selector: string) => {
  const match = async () => page.evaluate((s) => {
    const target = document.querySelector(s)?.getBoundingClientRect();
    const hole = document.querySelector('.spotlight-hole')?.getBoundingClientRect();
    const tip = document.querySelector('.spotlight-tip')?.getBoundingClientRect();
    if (!target || !hole || !tip) return false;
    return target.width > 0 && target.height > 0 &&
      Math.abs(hole.left - Math.max(0, target.left - 5)) <= 2 &&
      Math.abs(hole.top - Math.max(0, target.top - 5)) <= 2 &&
      tip.left >= 0 && tip.top >= 0 && tip.right <= innerWidth && tip.bottom <= innerHeight + 1;
  }, selector);
  await expect.poll(match).toBe(true);
};
test.describe('Hướng dẫn người học lần đầu và xem lại', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('khách mới: rọi các nút thật, quay lại một bước và mở bài đang học', async ({ page }) => {
    const authPage: string[] = [];
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame() && new URL(frame.url()).pathname === '/dang-nhap') authPage.push(frame.url());
    });
    await page.goto('/');
    const welcome = page.getByRole('dialog', { name: 'Chào bạn mới!' });
    await expect(welcome.getByRole('listitem')).toHaveCount(3);
    await expect(welcome.getByRole('button', { name: 'Học thử, chưa cần tài khoản' })).toHaveClass(/welcome-primary/);
    const guide = welcome.getByRole('button', { name: 'Xem hướng dẫn' });
    await guide.focus();
    await page.keyboard.press('Enter');
    await expect(tour(page)).toBeVisible();
    await expect(welcome).toHaveCount(0);
    await expect(tour(page).getByRole('heading', { name: 'Học', exact: true })).toBeFocused();
    await holeFor(page, '.tabbar a[href="/"]');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.learner-spotlight')))).toBe(true);
    const steps = [
      ['Luyện tập', '.tabbar a[href="/luyen-tap-chung"]'],
      ['Cu Tít', '.tabbar a[href="/hoi-thoai"]'],
      ['Bạn bè', '.tabbar a[href="/ban-be"]'],
      ['Hồ sơ', '.tabbar a[href="/ho-so"]'],
      ['Bản đồ học', '[data-tour="home-map"]'],
      ['Hướng dẫn sử dụng', '[data-tour="home-guide"]'],
      ['Học tiếp', '[data-tour="home-lesson"]']
    ];
    for (const [i, [name, sel]] of steps.entries()) {
      await tour(page).getByRole('button', { name: 'Tiếp', exact: true }).click();
      await expect(tour(page).getByRole('heading', { name, exact: true })).toBeVisible();
      await holeFor(page, sel);
      if (i === 0) {
        await tour(page).getByRole('button', { name: 'Quay lại' }).click();
        await holeFor(page, '.tabbar a[href="/"]');
        await tour(page).getByRole('button', { name: 'Tiếp', exact: true }).click();
      }
    }
    const actual = await page.locator('a[aria-current="step"][href^="/bai-hoc/"]').getAttribute('href');
    const start = tour(page).getByRole('link', { name: 'Mở bài này' });
    await expect(start).toHaveAttribute('href', actual!);
    await start.click();
    await expect(page).toHaveURL(new RegExp(actual + '$'));
    // Tour màn Học còn trong DOM một nhịp khi chunk bài đang tải: chờ đúng tour bài học.
    await expect(page.locator('dialog.learner-spotlight[data-tour-id="bai-hoc"]')).toBeVisible();
    await expect(tour(page)).toHaveCount(1, { timeout: 15_000 });
    await tour(page).getByRole('button', { name: 'Bỏ qua' }).click();
    await expect(page.locator('#ct-ex-q')).toBeVisible();
    await expect(tour(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('becutit.welcome'))).toBe('1');
    expect(authPage).toEqual([]);
  });

  test('tìm trong Cài đặt, xem sổ tay và mở tour lần đầu khi mất mạng', async ({ page, context }) => {
    const welcome = page.getByRole('dialog', { name: 'Chào bạn mới!' });
    await page.goto('/cai-dat');
    const link = page.getByRole('link', { name: /Hướng dẫn sử dụng/ });
    await expect(link).toHaveAttribute('href', '/huong-dan');
    // Lần mở kế thuộc quyền xử lý của SW; chưa từng mở route và chunk tour trước khi ngắt mạng.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await link.click();
    const heading = page.getByRole('heading', { level: 1, name: 'Hướng dẫn sử dụng' });
    await expect(heading).toBeVisible();
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await page.reload();
    await expect(heading).toBeVisible();
    await page.getByRole('searchbox', { name: 'Tìm nhanh' }).fill('ghep cau');
    await expect(page.getByRole('link', { name: 'Ghép câu', exact: true })).toHaveAttribute('href', '/ghep-cau');
    await page.getByRole('searchbox').clear();
    await page.getByRole('link', { name: 'Học theo lộ trình', exact: true }).click();
    await expect(tour(page)).toBeVisible();
    await holeFor(page, '.tabbar a[href="/"]');
    await tour(page).getByRole('button', { name: 'Bỏ qua' }).click();
    await expect(tour(page)).toHaveCount(0);
    await expect(page.locator('.tabbar a[href="/"]')).toBeFocused();
    await page.reload();
    await expect(welcome).toHaveCount(0);
    await expect(tour(page)).toHaveCount(0);
  });

  test('EN, giảm chuyển động, bàn phím và đổi kích thước không chặn lối thoát', async ({ browser }) => {
    const c = await browser.newContext({
      locale: 'en-US', reducedMotion: 'reduce',
      viewport: { width: 320, height: 580 }, isMobile: true, hasTouch: true
    });
    try {
      const p = await c.newPage();
      await p.goto('/');
      const welcome = p.getByRole('dialog', { name: 'Welcome!' });
      await expect(welcome.getByRole('button', { name: 'Try it first, no account yet' })).toBeVisible();
      const first = await new AxeBuilder({ page: p }).include('.welcome-sheet').withTags(tags).analyze();
      expect(first.violations.map((v) => v.id)).toEqual([]);
      await welcome.getByRole('button', { name: 'Explore the app' }).click();
      await expect(tour(p).getByRole('heading', { name: 'Learn', exact: true })).toHaveCSS('animation-name', 'none');
      const modal = await new AxeBuilder({ page: p }).include('.learner-spotlight').withTags(tags).analyze();
      expect(modal.violations.map((v) => v.id)).toEqual([]);
      await p.setViewportSize({ width: 390, height: 490 });
      await holeFor(p, '.tabbar a[href="/"]');
      await p.keyboard.press('Escape');
      await expect(tour(p)).toHaveCount(0);
      await p.goto('/cai-dat');
      await p.getByRole('link', { name: /How to use Cu Tít/ }).click();
      await expect(p.getByRole('heading', { level: 1, name: 'How to use Cu Tít' })).toBeVisible();
      await p.setViewportSize({ width: 320, height: 580 });
      const guide = p.locator('.learner-guide');
      const summary = guide.locator('summary').filter({ hasText: /^Vietnamese reference$/ });
      await summary.focus();
      await p.keyboard.press('Enter');
      await expect(guide.getByRole('link', { name: 'Forms of address', exact: true })).toBeVisible();
      await guide.getByRole('searchbox', { name: 'Quick search' }).fill('tone gym');
      await guide.locator('.guide-inset summary').filter({ hasText: /^Tone gym$/ }).click();
      await expect(guide.getByRole('link', { name: 'Open · Tone gym' })).toHaveAttribute('href', '/phong-thanh');
      const controls = guide.getByRole('link').or(guide.getByRole('searchbox')).or(guide.locator('summary'));
      const sizes = await controls.evaluateAll((items) => items
        .filter((item) => item.getClientRects().length > 0)
        .map((item) => {
          const { width, height } = item.getBoundingClientRect();
          return Math.min(width, height);
        }));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
      expect(await guide.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(320);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      const axe = await new AxeBuilder({ page: p }).include('.learner-guide').withTags(tags).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
      await p.goto('/');
      await expect(p.getByRole('heading', { level: 1, name: 'Hi there!' })).toBeVisible();
      await expect(welcome).toHaveCount(0);
    } finally { await c.close(); }
  });
});
