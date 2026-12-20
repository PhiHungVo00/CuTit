import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';
import { openMore } from './path-sheets';

for (const [width, height, locale] of [[320, 640, 'vi-VN'], [390, 844, 'en-US'], [1440, 900, 'vi-VN']] as const) {
  test('Tiến độ và Xếp lớp: vùng chạm và lối vào giữ đúng ở ' + width, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'pixel-7', 'ba kích thước được đặt tường minh');
    const en = locale === 'en-US';
    const mobile = width < 600;
    const context = await browser.newContext({ baseURL, locale, viewport: { width, height }, isMobile: mobile, hasTouch: mobile, storageState: WELCOME_SEEN_STATE, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await page.goto('/');
      const path = page.locator('.ct-chapters');
      const mission = path.locator('#current-mission a[aria-current=step]');
      await expect(mission).toHaveCount(1);
      await expect(mission).toHaveAttribute('href', /^\/bai-hoc\//);
      await expect(path.locator('.ct-shortcuts a[href="/on-tap"]')).toBeVisible();
      const more = await openMore(page, en);
      const progress = more.getByRole('link', { name: en ? 'Progress' : 'Tiến độ', exact: true });
      await expect(more.locator('a[href="/bat-dau"]')).toHaveCount(1);
      await expect(progress).toHaveAttribute('href', '/tien-do');
      const progressBox = (await progress.boundingBox())!;
      expect(Math.min(progressBox.width, progressBox.height)).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Escape');
      const view = await page.evaluate(() => document.documentElement.clientWidth);
      expect(await page.evaluate(() => document.querySelector('main')!.scrollWidth)).toBeLessThanOrEqual(view);
      const attachment = page.locator('#ct-week-sum');
      await expect(attachment).toBeHidden();
      await openMore(page, en);
      await progress.focus();
      await progress.press('Enter');
      await expect(page).toHaveURL(/\/tien-do$/);
      await page.goBack();
      await openMore(page, en);
      await expect(progress).toBeVisible();
      await page.keyboard.press('Escape');
      await page.locator('nav a[href="/ho-so"]').click();
      await expect(page.locator('main a[href="/bat-dau"]')).toHaveCount(0);
      await page.locator('nav a[href="/"]').click();
      const place = (await openMore(page, en)).locator('a[href="/bat-dau"]');
      await expect(place).toHaveCount(1);
      const box = (await place.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      if (mobile) await place.tap();
      else await place.click();
      await expect(page).toHaveURL(/\/bat-dau$/);
    } finally {
      await context.close();
    }
  });
}

test('Xếp lớp vào từ Thêm nếu mới, làm lại từ Tiến độ nếu đã xếp lớp', async ({ page }) => {
  await page.goto('/');
  await expect((await openMore(page)).getByRole('link', { name: 'Làm quen & xếp lớp' })).toHaveAttribute('href', '/bat-dau');
  await page.addInitScript(() => {
    const data = JSON.parse(localStorage.getItem('becutit.learner') ?? '{"state":{},"version":1}');
    data.state.profile = { ...data.state.profile, onboarded: true };
    localStorage.setItem('becutit.learner', JSON.stringify(data));
  });
  await page.goto('/tien-do');
  await expect(page.getByRole('link', { name: 'Làm lại bài xếp lớp' })).toHaveAttribute('href', '/bat-dau');
  await page.goto('/');
  const more = await openMore(page);
  await expect(more.locator('a[href="/tien-do"]')).toBeVisible();
  await expect(more.locator('a[href="/bat-dau"]')).toHaveCount(0);
});
