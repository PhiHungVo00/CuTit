import { expect, test, type Page } from '@playwright/test';

const viReminder = 'Mỗi ngày một chặng ngắn. Chọn chặng nổi bật trên bản đồ nhé!';
const enReminder = 'One short stop a day. Pick the highlighted stop on the map!';

async function seed(page: Page, uiLanguage: 'vi' | 'en', seenBubbleIntro = true) {
  await page.addInitScript(({ uiLanguage, seenBubbleIntro }) => {
    if (!localStorage.getItem('becutit.learner')) {
      localStorage.setItem('becutit.learner', JSON.stringify({
        version: 1, state: { seenLead: 1, profile: { onboarded: true, level: 1 }, preferences: { uiLanguage } }
      }));
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true, seenBubbleIntro } }));
    }
  }, { uiLanguage, seenBubbleIntro });
}

test('đóng khi đổi màn, chỉ hiện một lần mỗi ngày và hiện lại hôm sau khi ngoại tuyến', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 18, 12));
  await seed(page, 'vi');
  await page.goto('/');
  const reminder = page.getByRole('status').filter({ hasText: viReminder });
  await expect(page.locator('.app-head .eyebrow')).toHaveText('HÀNH TRÌNH CỦA BẠN · TRÌNH ĐỘ A1');
  await expect(reminder).toBeVisible();
  await page.getByRole('link', { name: 'Luyện tập', exact: true }).click();
  await expect(page).toHaveURL(/\/luyen-tap-chung$/);
  await expect(reminder).toHaveCount(0);
  await page.getByRole('link', { name: 'Học', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(reminder).toHaveCount(0);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Đang ngoại tuyến' })).toBeVisible();
  await expect(reminder).toHaveCount(0);
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  await page.reload();
  await expect(reminder).toBeVisible();
  await page.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
  await expect(reminder).toHaveCount(0);
});

test('ưu tiên giới thiệu Cu Tít, lời nhắc tiếng Anh chờ lần mở app sau', async ({ page }) => {
  await seed(page, 'en', false);
  await page.goto('/');
  const reminder = page.getByRole('status').filter({ hasText: enReminder });
  const intro = page.getByRole('dialog', { name: /Cu Tít is here/ });
  await expect(intro).toBeVisible();
  await expect(reminder).toHaveCount(0);
  await intro.getByRole('button', { name: 'Got it' }).click();
  await expect(intro).toHaveCount(0);
  await page.getByRole('link', { name: 'Practice', exact: true }).click();
  await expect(page).toHaveURL(/\/luyen-tap-chung$/);
  await page.getByRole('link', { name: 'Learn', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(reminder).toHaveCount(0);
  await page.reload();
  await expect(reminder).toBeVisible();
});


test('màn chào và spotlight hiện trước bong bóng', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('becutit.welcome'));
  await page.goto('/');
  const welcome = page.getByRole('dialog', { name: 'Chào bạn mới!' });
  await expect(welcome).toBeVisible();
  await expect(page.locator('.bubble-intro')).toHaveCount(0);
  await welcome.getByRole('button', { name: /Xem hướng dẫn/ }).click();
  const spotlight = page.locator('.learner-spotlight');
  await expect(spotlight).toBeVisible();
  await expect(page.locator('.bubble-intro')).toHaveCount(0);
  await spotlight.getByRole('button', { name: 'Bỏ qua' }).click();
  await expect(page.getByRole('dialog', { name: /Cu Tít ở đây/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: viReminder })).toHaveCount(0);
});

const viewports = [[320, 640], [390, 844], [1280, 800]];

for (const [width, height, lang] of viewports.flatMap(([w, h]) => [[w, h, 'vi'], [w, h, 'en']] as const)) {
  test(`bong bóng không che nút vào bài ở ${width}px${lang === 'en' ? ' (EN)' : ''}`, async ({ page }, testInfo) => {
    test.skip((testInfo.project.name === 'android-nho-320') !== (width === 320), 'Mỗi kích thước chỉ kiểm một lần');
    await page.setViewportSize({ width, height });
    await seed(page, lang);
    let loadPath!: () => void;
    const pathGate = new Promise<void>((resolve) => { loadPath = resolve; });
    await page.route('**/assets/PathHomeRoute-*.js', async (route) => {
      await pathGate;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const start = page.getByRole('link', { name: lang === 'vi' ? 'Bắt đầu bài đầu tiên' : 'Start your first lesson' });
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeVisible();
    await expect(start).toHaveCount(0);
    // So sánh trước và sau khi portal thật sự gắn huy hiệu vào đầu trang.
    const place = async () => {
      const box = (await heading.boundingBox())!;
      return { x: box.x, y: box.y, height: box.height };
    };
    const before = await place();
    loadPath();
    await expect(start).toBeVisible();
    await expect(page.locator('#path-head-slot .streak-button')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: lang === 'vi' ? viReminder : enReminder })).toBeVisible();
    expect(await place()).toEqual(before);
    await start.scrollIntoViewIfNeeded();
    await expect(start).toBeInViewport({ ratio: 1 });
    await start.click({ trial: true });
    const bubble = await page.locator('.bubble-intro').boundingBox();
    const cta = await start.boundingBox();
    expect(bubble && cta && bubble.x < cta.x + cta.width && cta.x < bubble.x + bubble.width &&
      bubble.y < cta.y + cta.height && cta.y < bubble.y + bubble.height).toBe(false);
  });
}

for (const [width, height] of viewports) {
  test(`mở tổng kết ở cuối trang khi bong bóng còn mở ở ${width}px`, async ({ page }, testInfo) => {
    test.skip((testInfo.project.name === 'android-nho-320') !== (width === 320), 'Mỗi kích thước chỉ kiểm một lần');
    await page.setViewportSize({ width, height });
    await seed(page, 'vi', false);
    await page.goto('/');
    const bubble = page.locator('.bubble-intro');
    const main = page.locator('.shell-main');
    const summary = page.locator('summary').filter({ hasText: 'Huy hiệu, tổng kết và nhắc học' });
    const tiles = page.locator('.map-links > a');

    for (const message of [/Cu Tít ở đây!/, viReminder]) {
      await expect(bubble).toContainText(message);
      await expect(summary).toBeVisible();
      await expect(tiles).toHaveCount(2);
      for (const tile of await tiles.all()) {
        await tile.scrollIntoViewIfNeeded();
        await expect(tile).toBeInViewport({ ratio: 1 });
        await tile.click({ trial: true });
        const [link, callout] = await Promise.all([tile.boundingBox(), bubble.boundingBox()]);
        expect(link && callout && link.x < callout.x + callout.width && callout.x < link.x + link.width &&
          link.y < callout.y + callout.height && callout.y < link.y + link.height).toBe(false);
      }
      await main.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await expect(summary).toBeInViewport({ ratio: 1 });
      const row = (await summary.boundingBox())!;
      expect(row.y + row.height).toBeLessThan((await bubble.boundingBox())!.y);
      await summary.click();
      await expect(page.getByRole('region', { name: 'Tổng kết tuần' })).toBeVisible();
      await expect(bubble).toBeVisible();

      await summary.click();
      const openHeight = await main.evaluate((el) => el.clientHeight);
      await bubble.getByRole('button', { name: 'Đã hiểu' }).click();
      await expect(bubble).toHaveCount(0);
      expect(await main.evaluate((el) => el.clientHeight)).toBeGreaterThan(openHeight);
      if (message !== viReminder) await page.reload();
    }
  });
}
