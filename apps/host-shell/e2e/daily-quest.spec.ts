import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { solveLesson, VI } from './lesson-helpers';
import { WELCOME_SEEN_STATE } from './welcome-state';
import { BUNDLED } from '@vietlearning/content';

const enabled = process.env.VITE_DAILY_QUEST_PREVIEW === 'true';
test('daily quests: disabled stays absent', async ({ page }) => {
  test.skip(enabled);
  await page.goto('/tien-do');
  await expect(page.getByRole('heading', { name: 'Nhiệm vụ hôm nay' })).toHaveCount(0);
  await expect(page.locator('.workspace .panel')).not.toHaveAttribute('style', /animation/);
  await page.goto('/on-tap/nhiem-vu');
  await expect(page.getByRole('button', { name: 'Bắt đầu ôn kỹ năng' })).toHaveCount(0);
});

for (const width of [390, 1280]) {
  test(`daily quests: row icons stay centered at ${width}px`, async ({ browser, baseURL }, info) => {
    test.skip(!enabled || info.project.name !== 'pixel-7');
    const page = await browser.newPage({
      baseURL, locale: 'vi-VN', viewport: { width, height: 844 }, storageState: WELCOME_SEEN_STATE
    });
    try {
      await page.goto('/tien-do');
      const quests = page.getByRole('region', { name: 'Nhiệm vụ hôm nay' });
      const icons = quests.getByRole('listitem').locator(':scope > span > svg');
      await expect(icons).toHaveCount(3);
      for (const icon of await icons.all()) await expect(icon).toBeVisible();
      const offsets = await icons.evaluateAll(nodes => nodes.map(icon => {
        const { x, y, width, height } = icon.getBoundingClientRect();
        const tile = icon.parentElement!.getBoundingClientRect();
        return {
          x: x + width / 2 - (tile.x + tile.width / 2),
          y: y + height / 2 - (tile.y + tile.height / 2)
        };
      }));
      for (const [index, { x, y }] of offsets.entries()) {
        expect(Math.abs(x), `Icon ${index + 1} horizontal offset`).toBeLessThan(0.5);
        expect(Math.abs(y), `Icon ${index + 1} vertical offset`).toBeLessThan(0.5);
      }
    } finally {
      await page.close();
    }
  });
}

test('daily quests: actual lesson and skill review, replay, next local day, narrow and desktop', async ({ browser, baseURL }, info) => {
  test.skip(!enabled || info.project.name !== 'pixel-7');
  test.setTimeout(180_000);
  const ctx = await browser.newContext({ baseURL, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh',
    viewport: { width: 390, height: 844 }, storageState: WELCOME_SEEN_STATE });
  try {
    const page = await ctx.newPage();
    await page.clock.setSystemTime(new Date('2026-12-16T04:00:00Z'));
    // App defaults to fixed light. Select its supported system mode before testing OS colour scheme.
    await page.addInitScript(() => {
      if (!localStorage.getItem('becutit.device')) {
        localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { theme: 'system' } }));
      }
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/tien-do');
    const quests = page.getByRole('region', { name: 'Nhiệm vụ hôm nay' });
    await expect(quests.getByRole('status')).toHaveText('0/3 đã hoàn thành');
    // Bật lại chuyển động có thể bắt đầu hiệu ứng mờ của khung bọc, kể cả khi nội dung đã hiện.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const fadedAncestor = await quests.evaluate(node => {
      for (let el: Element | null = node; el; el = el.parentElement) {
        if (Number(getComputedStyle(el).opacity) < 1 || el.getAnimations().some(a =>
          a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some(k => Number(k.opacity) < 1))) {
          return el.className;
        }
      }
      return null;
    });
    expect(fadedAncestor).toBeNull();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(quests.getByRole('link')).toHaveCount(1);
    await expect(quests.getByRole('link', { name: 'Mở lộ trình' })).toHaveAttribute('href', '/');
    await quests.screenshot({ path: info.outputPath('nhiem-vu-moi-0-390.png'), scale: 'css' });
    const path = quests.getByRole('link', { name: 'Mở lộ trình' });
    await page.setViewportSize({ width: 320, height: 720 });
    const rootFont = await page.addStyleTag({ content: 'html{font-size:200%!important}' });
    await expect(path).toBeVisible();
    expect(await quests.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
    expect(await path.locator('span').first().evaluate(n => parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(32);
    expect(await quests.locator('li strong').evaluateAll(nodes => nodes.every(n => n.clientHeight <= 3 * parseFloat(getComputedStyle(n).lineHeight) + 1))).toBe(true);
    expect((await path.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await page.setViewportSize({ width: 320, height: 1024 });
    await quests.screenshot({ path: info.outputPath('nhiem-vu-320-chu-lon-200.png'), scale: 'css' });
    await rootFont.evaluate(n => { n.parentNode?.removeChild(n); });
    await page.setViewportSize({ width: 390, height: 844 });
    await path.focus();
    await expect(path).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/bai-hoc/u1l1');
    await solveLesson(page, VI);
    await page.goto('/tien-do');
    await expect(quests.getByRole('status')).toHaveText('2/3 đã hoàn thành');
    await expect(quests.getByRole('link')).toHaveCount(1);
    await quests.screenshot({ path: info.outputPath('nhiem-vu-moi-2-390.png'), scale: 'css' });
    await quests.getByRole('link', { name: 'Mở ôn tập' }).click();
    const start = page.getByRole('button', { name: 'Bắt đầu ôn kỹ năng' });
    await start.click();
    const ex = page.locator('section[aria-labelledby="ct-ex-q"]');
    const reviewed = page.locator('.banner[role="status"]');
    for (let i = 0; i < 12; i++) {
      await expect(ex.or(reviewed)).toBeVisible();
      if (await reviewed.isVisible()) break;
      await ex.getByRole('group', { name: VI.choices }).getByRole('button').first().click();
      await ex.getByRole('button', { name: VI.next }).click();
    }
    await expect(reviewed).toBeVisible();
    await page.goto('/tien-do');
    await expect(quests.getByRole('status')).toHaveText('3/3 đã hoàn thành');
    await page.reload();
    await expect(quests.getByRole('status')).toHaveText('3/3 đã hoàn thành');
    await expect(quests.getByRole('link')).toHaveCount(0);
    await expect(quests.getByText('Xong cả ba rồi!')).toBeVisible();
    await quests.screenshot({ path: info.outputPath('nhiem-vu-moi-3-390.png'), scale: 'css' });
    for (const en of [false, true]) {
      if (en) {
        await page.goto('/cai-dat/ngon-ngu');
        await page.getByRole('radio', { name: /English/ }).check();
        await page.goto('/tien-do');
      }
      const region = page.getByRole('region', { name: en ? 'Daily quests' : 'Nhiệm vụ hôm nay' });
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await region.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
        const enlarged = await page.addStyleTag({ content: 'html{font-size:200%!important}' });
        expect(await region.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
        expect(await region.locator('li strong').first().evaluate(n => parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(26);
        expect(await region.locator('li strong').evaluateAll(nodes => nodes.every(n => n.clientHeight <= 3 * parseFloat(getComputedStyle(n).lineHeight) + 1))).toBe(true);
        await enlarged.evaluate(n => { n.parentNode?.removeChild(n); });
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
          await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
          const { violations } = await new AxeBuilder({ page }).include('.ct-quests').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
          expect(violations).toEqual([]);
          if (en && width === 320 && colorScheme === 'dark') await region.screenshot({
            path: info.outputPath('daily-quests-complete-320-dark.png'), scale: 'css'
          });
          if (!en && width === 1440 && colorScheme === 'light') await page.screenshot({
            path: info.outputPath('nhiem-vu-moi-3-1440.png'), scale: 'css'
          });
        }
      }
    }
    await page.clock.setSystemTime(new Date('2026-12-16T17:01:00Z')); // hôm sau, giờ VN
    await page.reload();
    const english = page.getByRole('region', { name: 'Daily quests' });
    await expect(english.getByRole('status')).toHaveText('0/3 complete');
  } finally { await ctx.close(); }
});


test('daily quests: a completed course has an attainable path goal by grading real due cards', async ({ browser, baseURL }, info) => {
  test.skip(!enabled || info.project.name !== 'pixel-7');
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ baseURL, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh',
    viewport: { width: 320, height: 720 }, storageState: WELCOME_SEEN_STATE });
  try {
    const page = await ctx.newPage();
    await page.clock.setSystemTime(new Date('2026-12-16T04:00:00Z'));
    const regular = BUNDLED.course.units.filter(u => u.reviewed && u.id !== 'u0').flatMap(u => u.lessons.filter(l => !l.roleplay).map(l => l.id));
    expect(regular.length).toBeGreaterThan(0);
    await page.addInitScript(({ ids, date }) => {
      if (localStorage.getItem('quest-test-seed')) return;
      localStorage.setItem('quest-test-seed', '1');
      localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: {
        lessons: Object.fromEntries(ids.map(id => [id, { best: 1, times: 1, at: date }]))
      }}));
      localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
        srs: { 'path:meaning:w1': { itemRef: 'path:meaning:w1', front: 'chào', back: 'Hello', source: 'drill',
          ease: 250, intervalDays: 0, repetitions: 0, dueAt: date } }
      }}));
    }, { ids: regular, date: '2026-12-15T08:00:00.000Z' });
    await page.goto('/tien-do');
    const board = page.getByRole('region', { name: 'Nhiệm vụ hôm nay' });
    await expect(board.getByText('Ôn để giữ vững lộ trình')).toBeVisible();
    await expect(board.getByRole('link', { name: 'Mở lộ trình' })).toBeVisible();
    // Replay on a completed path counts only as the daily lesson. The sole quest CTA then guides to the real due set.
    await expect(board.getByRole('link')).toHaveCount(1);
    await page.goto('/bai-hoc/u1l1');
    await solveLesson(page, VI);
    await page.goto('/tien-do');
    await expect(board.getByRole('status')).toHaveText('1/3 đã hoàn thành');
    await board.getByRole('link', { name: 'Mở ôn tập' }).click();
    await page.getByRole('button', { name: /^Ôn 1 thẻ/ }).click();
    await page.getByRole('button', { name: 'Lật thẻ' }).click();
    await page.getByRole('button', { name: /^Quên/ }).click();
    await page.goto('/tien-do');
    await expect(board.getByRole('status')).toHaveText('3/3 đã hoàn thành');
    await expect(board.getByRole('link')).toHaveCount(0);
  } finally { await ctx.close(); }
});
