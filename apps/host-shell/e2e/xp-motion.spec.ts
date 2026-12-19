import { expect, test, type Page } from '@playwright/test';
import { VI, solveLesson } from './lesson-helpers';
import { openChapters, openMore } from './path-sheets';

const WIDTH = 360;
const HEIGHT = 780;

async function prepare(page: Page, appReduce = false) {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.addInitScript((reducedMotion) => {
    if (localStorage.getItem('xp-motion-fixture')) return;
    const d = new Date();
    const day = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    localStorage.setItem('xp-motion-fixture', '1');
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: {
      seenBubbleIntro: true, lastHomeReminderDay: day, music: false, reducedMotion
    } }));
    localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
      preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: true }
    } }));
    localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: { xpByDay: { [day]: 41 } } }));
  }, appReduce);
}

function storedXp(page: Page) {
  return page.evaluate(() => Object.values<number>(JSON.parse(localStorage.getItem('becutit.progress')!).state.xpByDay)
    .reduce((sum, value) => sum + value, 0));
}

const screenshot = async (page: Page, name: string) => {
  if (process.env.XP_MOTION_PROOF) await page.screenshot({ scale: 'css', path: `${process.env.XP_MOTION_PROOF}/${name}.png` });
};

for (const reduced of ['no', 'os', 'app'] as const) {
  test(`điểm thật của bài học và chuyển động lúc trở về ở 360 px · ${reduced}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'pixel-7', 'Ca này ghim viewport đúng 360 px');
    await page.emulateMedia({ reducedMotion: reduced === 'os' ? 'reduce' : 'no-preference' });
    await page.addInitScript(() => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        if (this.classList.contains('ct-path-page')) this.setAttribute('data-xp-motion-page', 'true');
        return animate.apply(this, args);
      };
    });
    await prepare(page, reduced === 'app');
    await page.goto('/');
    const initial = page.locator('.ct-head-xp');
    await expect(initial).toHaveText('41 XP');
    const step = page.locator('a[aria-current=step]');
    await expect(step).toHaveCSS('animation-name', reduced === 'no' ? 'bob' : 'none');
    await step.click();
    const meter = page.locator('.q-top .gain');
    await expect(meter).toHaveCSS('transition-property', reduced === 'no' ? 'transform' : 'none');
    if (reduced === 'no') await expect(page.locator('.ct-path-page')).toHaveAttribute('data-xp-motion-page', 'true');
    else await expect(page.locator('[data-xp-motion-page]')).toHaveCount(0);
    expect(await storedXp(page)).toBe(41);

    await solveLesson(page, VI, new Map(), async () => {
      // Trả lời trong bài không tự cấp XP trước khi chốt bài.
      expect(await storedXp(page)).toBe(41);
    });
    const xp = Number(await page.getByTestId('xp-count').textContent());
    expect(xp).toBeGreaterThan(0);
    await expect(page.getByTestId('xp-final')).toHaveAttribute('aria-label', `+${xp} XP`);
    const ticket = page.locator('.ct-reward-xp');
    await expect(ticket).toHaveCSS('animation-name', reduced === 'no' ? 'ct-ticket' : 'none');
    expect(await storedXp(page)).toBe(41 + xp);
    if (reduced === 'no') await screenshot(page, '1-xp-cua-bai-360');

    if (reduced === 'no') await page.evaluate(() => {
      document.addEventListener('animationstart', (event) => {
        if (event.animationName !== 'ct-xp') return;
        const animation = (event.target as HTMLElement).getAnimations()[0];
        animation.pause();
        animation.currentTime = 220;
      });
    });
    await page.getByRole('link', { name: 'Về lộ trình' }).click();
    const count = page.locator('.ct-xp-count');
    await expect(page.getByTestId('xp')).toHaveText(String(41 + xp));
    await expect(count).toHaveCSS('animation-name', reduced === 'no' ? 'ct-xp' : 'none');
    if (reduced === 'no') {
      await expect.poll(async () => Number(await count.evaluate((node) => getComputedStyle(node).getPropertyValue('--ct-xp')))).toBeGreaterThan(41);
      expect(Number(await count.evaluate((node) => getComputedStyle(node).getPropertyValue('--ct-xp')))).toBeLessThan(41 + xp);
      await screenshot(page, '2-bo-dem-tren-lo-trinh-360');
      await count.evaluate((node) => node.getAnimations().forEach((animation) => animation.finish()));
    }
    await expect(count).toHaveCSS('--ct-xp', String(41 + xp));

    // Không chạy lại thưởng cũ sau refresh: chỉ đổi cách trình bày, không đụng điểm.
    await page.reload();
    await expect(page.locator('.ct-xp-count')).toHaveCount(0);
    await expect(page.getByTestId('xp')).toHaveText(String(41 + xp));
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`bảng Chương, Thêm và Sổ xưng hô giữ focus và tôn trọng chuyển động · ${reducedMotion}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'pixel-7', 'Ca này ghim viewport đúng 360 px');
    await page.emulateMedia({ reducedMotion });
    await prepare(page);
    await page.goto('/');
    const picker = page.getByRole('button', { name: /^Chương \d/ });
    const moreTrigger = page.getByRole('button', { name: 'Thêm', exact: true });
    for (const [open, trigger] of [[openChapters, picker], [openMore, moreTrigger]] as const) {
      const dialog = await open(page);
      const close = dialog.getByRole('button', { name: 'Đóng' });
      await expect(close).toBeFocused();
      if (open === openMore && reducedMotion === 'no-preference') await screenshot(page, '3-bang-them-360');
      const exit = await close.evaluate((button) => {
        const dialog = button.closest('dialog')!;
        (button as HTMLElement).click();
        return dialog.getAnimations().some((animation) => animation.effect?.getTiming().duration === 120);
      });
      expect(exit).toBe(reducedMotion === 'no-preference');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
    await page.goto('/xung-ho');
    const pairs = page.getByRole('button', { name: 'Bảng 20 cặp chuẩn' });
    await pairs.click();
    const drawer = page.getByRole('dialog', { name: 'Bảng 20 cặp xưng hô chuẩn' });
    await expect(drawer).toBeVisible();
    if (reducedMotion === 'reduce') expect(await drawer.evaluate((node) => node.getAnimations().length)).toBe(0);
    const drawerClose = drawer.getByRole('button', { name: 'Đóng' });
    if (reducedMotion === 'no-preference') await screenshot(page, '4-so-xung-ho-360');
    const exit = await drawerClose.evaluate((button) => {
      const dialog = button.closest('[role=dialog]')!;
      (button as HTMLElement).click();
      return dialog.getAnimations().some((animation) => animation.effect?.getTiming().duration === 120);
    });
    expect(exit).toBe(reducedMotion === 'no-preference');
    await expect(drawer).toHaveCount(0);
    await expect(pairs).toBeFocused();
  });
}
