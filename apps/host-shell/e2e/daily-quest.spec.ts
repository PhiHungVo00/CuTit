import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { solveLesson, VI } from './lesson-helpers';

test('nhiệm vụ một bài theo tiến độ thật trên máy, sang ngày mới không ghi điểm cũ', async ({ page }, info) => {
  test.skip(process.env.VITE_DAILY_QUEST_PREVIEW !== 'true' || info.project.name !== 'pixel-7', 'cờ xem thử riêng');
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/tien-do');
  const view = page.getByRole('region', { name: 'Nhiệm vụ hôm nay', exact: true });
  const bar = view.getByRole('progressbar');
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await expect(view.getByRole('link', { name: 'Vào lộ trình' })).toHaveAttribute('href', '/');
  await expect(view.getByText('Tính bài đã học trên thiết bị này.')).toBeVisible();
  await view.screenshot({ path: info.outputPath('quest-start-320.png') });
  await view.getByRole('link', { name: 'Vào lộ trình' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/bai-hoc/u1l1');
  await solveLesson(page, VI);
  await page.goto('/tien-do');
  await expect(bar).toHaveAttribute('aria-valuenow', '1');
  await expect(view.getByRole('status')).toContainText('Đã hoàn thành hôm nay');
  await page.reload();
  await expect(bar).toHaveAttribute('aria-valuenow', '1');
  await view.screenshot({ path: info.outputPath('quest-done-320.png') });
  expect((await new AxeBuilder({ page }).include('section[aria-labelledby="ct-daily-quest"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 8);
  await page.clock.setFixedTime(tomorrow);
  await page.goto('/tien-do');
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await page.goto('/cai-dat/ngon-ngu');
  await page.getByRole('radio', { name: 'English' }).check();
  await page.goto('/tien-do');
  const en = page.getByRole('region', { name: 'Today’s quest', exact: true });
  await expect(en.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    expect(await en.evaluate((node) => node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (width === 390) await en.screenshot({ path: info.outputPath('quest-next-day-en-390.png') });
  }
});

test('bản thông thường không có nhiệm vụ xem thử', async ({ page }, info) => {
  test.skip(process.env.VITE_DAILY_QUEST_PREVIEW === 'true' || info.project.name !== 'pixel-7', 'đối chứng cờ tắt');
  await page.goto('/tien-do');
  await expect(page.getByRole('heading', { name: 'Tiến độ học' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nhiệm vụ hôm nay' })).toHaveCount(0);
});
