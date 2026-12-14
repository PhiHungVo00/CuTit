import { expect, test } from '@playwright/test';

test('hướng dẫn lần đầu, nhãn trình độ khi quay lại và khi ngoại tuyến', async ({ page }) => {
  if (page.viewportSize()?.width !== 320) await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('becutit.learner')) {
      localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: { profile: { onboarded: true, level: 1 } } }));
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true, seenBubbleIntro: true } }));
    }
  });
  await page.goto('/');
  const lead = page.locator('.cu-lead');
  const summary = lead.locator('summary');
  const start = page.getByRole('link', { name: 'Bắt đầu bài đầu tiên' });
  await expect(lead).toContainText('Trình độ A1 · Mỗi ngày một chặng ngắn');
  await expect(start).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  const first = await lead.evaluate((el) => el.clientHeight);
  await page.getByRole('navigation').getByRole('link', { name: 'Luyện tập', exact: true }).click();
  await expect(page.locator('.practice-hero a')).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Học', exact: true }).click();
  await expect(summary).toHaveText('Trình độ A1');
  await expect(lead).toHaveJSProperty('open', false);
  await expect(start).toBeVisible();
  const compact = await lead.evaluate((el) => el.clientHeight);
  expect(compact).toBeLessThan(first);
  expect(compact).toBeGreaterThanOrEqual(44);
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(lead).toHaveJSProperty('open', true);
  await expect(lead).toContainText('Mỗi ngày một chặng ngắn');
  await summary.click();
  await expect(lead).toHaveJSProperty('open', false);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'ngoại tuyến' })).toBeVisible();
  await expect(summary).toHaveText('Trình độ A1');
  await expect(lead).toHaveJSProperty('open', false);
  await lead.evaluate((el) => { el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * 1.3}px`; });
  expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await summary.click();
  await expect(lead).toHaveJSProperty('open', true);
  await summary.click();
  await start.scrollIntoViewIfNeeded();
  await expect(start).toBeInViewport({ ratio: 1 });
});
