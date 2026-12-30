import { expect, test } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';
import { openMore } from './path-sheets';

for (const [width, height, locale] of [[320, 640, 'vi-VN'], [360, 800, 'en-US'], [390, 844, 'en-US'], [1440, 900, 'vi-VN']] as const) {
  test('Tiến độ và Xếp lớp: vùng chạm và lối vào giữ đúng ở ' + width, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'pixel-7', 'kích thước được đặt tường minh');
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
      const guide = page.locator('.home-head').getByRole('link', { name: en ? 'User guide' : 'Hướng dẫn sử dụng' });
      const ring = page.locator('#path-head-slot').getByRole('progressbar');
      await expect(guide).toBeVisible();
      await expect(ring).toBeVisible();
      const guideBox = (await guide.boundingBox())!;
      const ringBox = (await ring.boundingBox())!;
      const titleBox = (await page.locator('#view-title').boundingBox())!;
      expect(Math.min(guideBox.width, guideBox.height)).toBeGreaterThanOrEqual(44);
      expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(guideBox.x + 1);
      expect(guideBox.x + guideBox.width).toBeLessThanOrEqual(ringBox.x + 1);
      expect(ringBox.x + ringBox.width).toBeLessThanOrEqual(width);
      await guide.click();
      await expect(page).toHaveURL(/\/huong-dan$/);
      await expect(page.getByRole('searchbox')).toBeVisible();
      await page.goBack();
      const placement = path.locator('#current-mission').getByRole('link', { name: en
        ? 'Know some Vietnamese? Take the placement test'
        : 'Đã biết chút tiếng Việt? Làm bài xếp lớp' });
      await expect(placement).toHaveAttribute('href', '/bat-dau');
      const placementBox = (await placement.boundingBox())!;
      const missionBox = (await mission.boundingBox())!;
      const nextRowBox = (await path.locator('.ct-map-mission + .ct-map-row').boundingBox())!;
      expect(placementBox.y).toBeGreaterThanOrEqual(missionBox.y + missionBox.height - 1);
      expect(placementBox.y + placementBox.height).toBeLessThanOrEqual(nextRowBox.y + 1);
      await placement.click();
      await expect(page).toHaveURL(/\/bat-dau$/);
      await page.goBack();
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
  await expect(page.locator('#current-mission a[href="/bat-dau"]')).toHaveCount(0);
  const more = await openMore(page);
  await expect(more.locator('a[href="/tien-do"]')).toBeVisible();
  await expect(more.locator('a[href="/bat-dau"]')).toHaveCount(0);
});

test('Lộ trình ẩn lời mời xếp lớp sau khi đã học bài đầu', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: { lessonsDone: 1 } }));
  });
  await page.goto('/');
  const mission = page.locator('#current-mission');
  await expect(mission.locator('[data-tour="home-lesson"]')).toBeVisible();
  await expect(mission.locator('a[href="/bat-dau"]')).toHaveCount(0);
});
