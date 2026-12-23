import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const viReminder = 'Mỗi ngày một chặng ngắn. Chọn chặng nổi bật trên bản đồ nhé!';
const enReminder = 'One short stop a day. Pick the highlighted stop on the map!';

async function seed(page: Page, uiLanguage: 'vi' | 'en', seenBubbleIntro = true, skipIntro = false, due = 0) {
  await page.addInitScript(({ uiLanguage, seenBubbleIntro, skipIntro, due }) => {
    if (!localStorage.getItem('becutit.learner')) {
      localStorage.setItem('becutit.learner', JSON.stringify({
        version: 1, state: {
          seenLead: 1, profile: { onboarded: true, level: 1, skipIntro }, preferences: { uiLanguage },
          srs: Object.fromEntries(Array.from({ length: due }, (_, i) => [i, { dueAt: '2026-01-01T00:00:00Z' }]))
        }
      }));
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true, seenBubbleIntro } }));
    }
  }, { uiLanguage, seenBubbleIntro, skipIntro, due });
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

for (const [width, height] of [[360, 800], [412, 915]]) {
  test(`cuộn hết bản đồ Chào hỏi khi lời nhắc đang hiện ở ${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'pixel-7', 'Mỗi kích thước chỉ kiểm một lần');
    await page.setViewportSize({ width, height });
    await seed(page, 'vi', true, true);
    await page.addInitScript(() => {
      const completed = { at: new Date().toISOString(), best: 1, times: 1 };
      localStorage.setItem('becutit.progress', JSON.stringify({
        version: 1, state: { lessons: { u1l1: completed, u1l2: completed } }
      }));
    });
    await page.goto('/');

    const chapter = page.getByRole('region', { name: 'Chào hỏi & xưng hô' });
    await expect(chapter.locator('[aria-current="step"]')).toHaveAttribute('href', '/bai-hoc/u1l3');
    const bubble = page.locator('.bubble-intro');
    await expect(bubble.getByRole('status')).toHaveText(viReminder);
    await page.evaluate(() => document.fonts.ready.then(() => true));

    const main = page.locator('.shell-main');
    const tabs = page.locator('.tabs-host');
    const lastStop = chapter.locator('[data-lesson=u1l4]');
    const [scrollport, tabBar] = await Promise.all([main.boundingBox(), tabs.boundingBox()]);
    expect(scrollport!.y + scrollport!.height).toBeCloseTo(tabBar!.y, 0);

    const scrolled = await main.evaluate((el) => {
      const start = el.scrollTop;
      el.scrollTop = el.scrollHeight;
      return el.scrollTop > start;
    });
    expect(scrolled).toBe(true);
    await expect(lastStop).toBeInViewport({ ratio: 1 });
    const [frame, callout] = await Promise.all([chapter.boundingBox(), bubble.boundingBox()]);
    expect(frame!.y + frame!.height).toBeLessThan(callout!.y);
    await lastStop.click({ trial: true });
  });
}

for (const [width, height, lang] of viewports.flatMap(([w, h]) => [[w, h, 'vi'], [w, h, 'en']] as const)) {
  test(`bong bóng không che nút vào bài ở ${width}px${lang === 'en' ? ' (EN)' : ''}`, async ({ page }, testInfo) => {
    test.skip((testInfo.project.name === 'android-nho-320') !== (width === 320), 'Mỗi kích thước chỉ kiểm một lần');
    await page.setViewportSize({ width, height });
    await seed(page, lang, true, true, 123);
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
    await expect(page.locator('.tab-study .tab-study-streak')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: lang === 'vi' ? viReminder : enReminder })).toBeVisible();
    expect(await place()).toEqual(before);
    await start.scrollIntoViewIfNeeded();
    await expect(start).toBeInViewport({ ratio: 1 });
    await start.click({ trial: true });
    const bubble = await page.locator('.bubble-intro').boundingBox();
    const cta = await start.boundingBox();
    expect(bubble && cta && bubble.x < cta.x + cta.width && cta.x < bubble.x + bubble.width &&
      bubble.y < cta.y + cta.height && cta.y < bubble.y + bubble.height).toBe(false);

    const shortcuts = page.locator('.ct-shortcuts > *');
    await expect(shortcuts).toHaveCount(2);
    await expect(shortcuts.first().locator('small')).toHaveText('123');
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const sizes = await shortcuts.evaluateAll((items) => items.map((item) => {
      const bounds = item.getBoundingClientRect();
      const icon = item.querySelector('svg')!.getBoundingClientRect();
      const label = item.querySelector('span')!;
      const badge = item.querySelector('small')?.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(label);
      const line = text.getBoundingClientRect();
      return {
        x: bounds.left, right: bounds.right, y: bounds.top, width: bounds.width, height: bounds.height,
        iconInside: icon.width > 0 && icon.height > 0 && icon.left >= bounds.left && icon.right <= line.left &&
          icon.top >= bounds.top && icon.bottom <= bounds.bottom,
        badgeInside: !badge || (badge.left >= line.right && badge.right <= bounds.right),
        text: [line.left, line.right], lines: text.getClientRects().length,
        font: getComputedStyle(label).fontSize, chapterRight: item.closest('.world')!.getBoundingClientRect().right
      };
    }));
    for (const [i, box] of sizes.entries()) {
      expect(box.x).toBeGreaterThanOrEqual(i ? sizes[i - 1]!.right : 0);
      expect(box.right).toBeLessThanOrEqual(Math.min(box.chapterRight, width));
      expect(box.y).toBe(sizes[0]!.y);
      expect(box.width).toBeCloseTo(sizes[0]!.width, 0);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(48);
      expect(box.height).toBeLessThanOrEqual(60);
      expect(box.iconInside).toBe(true);
      expect(box.badgeInside).toBe(true);
      expect(box.lines).toBe(1);
      expect(box.font).toBe('12px');
      expect(box.text[0]).toBeGreaterThanOrEqual(box.x);
      expect(box.text[1]).toBeLessThanOrEqual(box.right);
    }
    const gap = sizes[1]!.x - sizes[0]!.right;
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(12);
    const { violations } = await new AxeBuilder({ page }).include('.ct-shortcuts').withRules(['label-content-name-mismatch']).analyze();
    expect(violations).toEqual([]);
  });
}

for (const [width, height] of viewports) {
  test(`mở tổng kết khi bong bóng còn mở ở ${width}px`, async ({ page }, testInfo) => {
    test.skip((testInfo.project.name === 'android-nho-320') !== (width === 320), 'Mỗi kích thước chỉ kiểm một lần');
    await page.setViewportSize({ width, height });
    await seed(page, 'vi', false, true);
    await page.goto('/');
    const bubble = page.locator('.bubble-intro');
    const main = page.locator('.shell-main');
    const summary = page.getByRole('button', { name: 'Thêm', exact: true });
    const shortcuts = page.locator('.world > .ct-map + .ct-shortcuts');
    const tiles = shortcuts.locator(':scope > *');

    for (const message of [/Cu Tít ở đây!/, viReminder]) {
      await expect(bubble).toContainText(message);
      await expect(summary).toBeVisible();
      await expect(tiles).toHaveCount(2);
      expect(await shortcuts.evaluate((row) =>
        row.getBoundingClientRect().top >= row.previousElementSibling!.getBoundingClientRect().bottom)).toBe(true);
      await shortcuts.evaluate((row) => row.scrollIntoView({ block: 'center' }));
      await expect(shortcuts).toBeInViewport({ ratio: 1 });
      const actions = (await shortcuts.boundingBox())!;
      expect(actions.y + actions.height).toBeLessThan((await bubble.boundingBox())!.y);
      for (const tile of await tiles.all()) {
        await expect(tile).toBeInViewport({ ratio: 1 });
        await tile.click({ trial: true });
        const [link, callout] = await Promise.all([tile.boundingBox(), bubble.boundingBox()]);
        expect(link && callout && link.x < callout.x + callout.width && callout.x < link.x + link.width &&
          link.y < callout.y + callout.height && callout.y < link.y + link.height).toBe(false);
      }
      for (const stop of await page.locator('.ct-map :is(.pin-copy strong, .mission h3)').all()) {
        await stop.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await expect(stop).toBeInViewport({ ratio: 1 });
        const [label, callout] = await Promise.all([stop.boundingBox(), bubble.boundingBox()]);
        expect(label && callout && label.x < callout.x + callout.width && callout.x < label.x + label.width &&
          label.y < callout.y + callout.height && callout.y < label.y + label.height).toBe(false);
      }
      await summary.scrollIntoViewIfNeeded();
      await expect(summary).toBeInViewport({ ratio: 1 });
      const row = (await summary.boundingBox())!;
      expect(row.y + row.height).toBeLessThan((await bubble.boundingBox())!.y);
      await summary.click();
      await page.getByRole('dialog', { name: 'Thêm' }).getByRole('button', { name: 'Huy hiệu & nhắc học' }).click();
      await expect(page.getByRole('region', { name: 'Tổng kết tuần' })).toBeVisible();
      await expect(bubble).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(summary).toBeFocused();
      const openHeight = await main.evaluate((el) => el.clientHeight);
      expect(await main.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))).toBeGreaterThan(0);
      await bubble.getByRole('button', { name: 'Đã hiểu' }).click();
      await expect(bubble).toHaveCount(0);
      expect(await main.evaluate((el) => el.clientHeight)).toBe(openHeight);
      await expect(main).toHaveCSS('padding-bottom', '0px');
      if (message !== viReminder) await page.reload();
    }
  });
}
