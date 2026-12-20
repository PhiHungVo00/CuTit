import { expect, test } from '@playwright/test';

test('mở link tiếng Anh lần đầu, giữ query/hash và giữ tiếng Anh sau khi tải lại', async ({ page }) => {
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const learn = document.querySelector('.tabbar a[href="/"]');
      if (!learn) return;
      document.documentElement.dataset.firstLearnLabel = learn.textContent?.trim();
      observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await page.goto('/?lang=en&tab=dang-ky#form');
  await expect(page.getByRole('link', { name: 'Learn', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-first-learn-label', 'Learn');
  await expect(page).toHaveURL(/\/\?tab=dang-ky#form$/);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Learn', exact: true })).toBeVisible();
});

const saved = (state: object) => JSON.stringify({ version: 2, state });

test('máy từng mở app mà chưa tự chọn ngôn ngữ: link tiếng Anh vẫn có tác dụng', async ({ page }) => {
  await page.addInitScript((v) => localStorage.getItem('becutit.learner') ?? localStorage.setItem('becutit.learner', v),
    saved({ preferences: { uiLanguage: 'vi' } }));
  await page.goto('/?lang=en');
  await expect(page.getByRole('link', { name: 'Learn', exact: true })).toBeVisible();
});

test('đã tự chọn tiếng Việt trong app: link tiếng Anh không đổi', async ({ page }) => {
  await page.addInitScript((v) => localStorage.getItem('becutit.learner') ?? localStorage.setItem('becutit.learner', v),
    saved({ preferences: { uiLanguage: 'vi' }, languageChosen: true }));
  await page.goto('/?lang=en');
  await expect(page.getByRole('link', { name: 'Học', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('bỏ qua giá trị lang không hợp lệ', async ({ page }) => {
  await page.goto('/?lang=fr');
  await expect(page.getByRole('link', { name: 'Học', exact: true })).toBeVisible();
});

test('PWA phục vụ link tiếng Anh từ bản lưu khi mất mạng', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(() => localStorage.removeItem('becutit.learner'));
  await context.setOffline(true);
  const response = await page.goto('/?lang=en');
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole('link', { name: 'Learn', exact: true })).toBeVisible();
});
