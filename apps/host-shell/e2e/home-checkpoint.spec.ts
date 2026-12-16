import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

for (const [width, height, locale] of [[320, 640, 'vi-VN'], [390, 844, 'en-US'], [1440, 900, 'vi-VN']] as const) {
  test('Trạm Cu Tít: vùng chạm và lối vào giữ đúng ở ' + width, async ({ browser, baseURL }, info) => {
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
      await expect(path.locator('.map-links a[href="/on-tap"]')).toBeVisible();
      const checkpoint = page.locator('[data-tram-cu-tit]');
      const progress = checkpoint.getByRole('link', { name: en ? 'Study progress' : 'Xem tiến độ' });
      const place = checkpoint.getByRole('link', { name: en ? 'Find your level' : 'Xếp lớp' });
      await expect(progress).toHaveAttribute('href', '/tien-do');
      await expect(place).toHaveAttribute('href', '/bat-dau');
      for (const link of [progress, place]) {
        const box = await link.boundingBox();
        expect(box).not.toBeNull();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
      }
      const view = await page.evaluate(() => document.documentElement.clientWidth);
      expect(await page.evaluate(() => document.querySelector('main')!.scrollWidth)).toBeLessThanOrEqual(view);
      const attachment = page.locator('#ct-week-sum');
      await expect(attachment).toBeHidden();
      await progress.focus();
      await progress.press('Enter');
      await expect(page).toHaveURL(/\/tien-do$/);
      await page.goBack();
      await expect(progress).toBeVisible();
      if (mobile) await place.tap();
      else await place.click();
      await expect(page).toHaveURL(/\/bat-dau$/);
    } finally {
      await context.close();
    }
  });
}

test('Trạm Cu Tít: người học đã làm quen không thấy lời mời xếp lớp', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-tram-cu-tit] a[href="/bat-dau"]')).toBeVisible();
  await page.addInitScript(() => {
    const stored = localStorage.getItem('becutit.learner');
    if (!stored) return;
    const data = JSON.parse(stored);
    data.state.profile.onboarded = true;
    localStorage.setItem('becutit.learner', JSON.stringify(data));
  });
  await page.reload();
  const checkpoint = page.locator('[data-tram-cu-tit]');
  await expect(checkpoint.locator('a[href="/tien-do"]')).toBeVisible();
  await expect(checkpoint.locator('a[href="/bat-dau"]')).toHaveCount(0);
});
