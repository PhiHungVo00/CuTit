import { expect, test } from '@playwright/test';

test('nút vào bài trên màn nhỏ: đủ chỗ, cả khi ngoại tuyến và tăng cỡ chữ', async ({ page }) => {
  const small = page.viewportSize()?.width === 320;
  if (!small) await page.setViewportSize({ width: 390, height: 844 });
  // Dùng bài có thêm tiêu đề “Nhập môn”, nhãn chương dài và nút dài nhất.
  await page.route('**/v1/content/manifest', (route) => route.abort('internetdisconnected'));
  await page.addInitScript(() => {
    localStorage.setItem('becutit.draftDialogues', '1');
    localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: { profile: { onboarded: true } } }));
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true, seenBubbleIntro: true } }));
  });
  await page.goto('/');
  const cta = page.getByRole('link', { name: 'Bắt đầu bài đầu tiên' });
  await expect(cta).toHaveAttribute('href', '/bai-hoc/u0al1');
  await page.evaluate(async () => { await document.fonts.ready; });
  await expect(cta).toBeInViewport({ ratio: 1 });
  expect(await cta.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  const review = page.getByRole('link', { name: /Ôn tập.*Lỗi gần đây/ });
  await expect(review).toHaveAttribute('href', '/on-tap');
  await expect(review).toBeInViewport({ ratio: 1 });
  await expect.poll(() => review.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 5));
  })).toBe(true);
  // Bài gợi ý nổi bật, nhưng các bài chưa làm vẫn có link thật, không được ghi như khóa.
  const future = page.locator('.ct-trail a[href^="/bai-hoc/"][data-state="open"]').first();
  await expect(future).toContainText('Chưa học');

  // Khi khung nhìn hẹp hơn nữa, giữ nguyên cỡ chữ và cho cuộn đến toàn bộ nút.
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'ngoại tuyến' })).toBeVisible();
  await expect(cta).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  await cta.scrollIntoViewIfNeeded();
  await expect(cta).toBeInViewport({ ratio: 1 });

  await page.locator('.cu-lead, .world-heading h2, .mission h3, .mission .cta').evaluateAll((nodes) => {
    for (const el of nodes) (el as HTMLElement).style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * 1.3}px`;
  });
  await cta.scrollIntoViewIfNeeded();
  await expect(cta).toBeInViewport({ ratio: 1 });
  await cta.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(cta).toBeFocused();
  await expect(cta).toBeInViewport({ ratio: 1 });
  expect(await cta.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height >= 44)).toBe(true);
  // Khung quà không được đè lên phần dưới của nút.
  expect(await cta.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 5));
  })).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'a', exact: true })).toBeVisible();
});
