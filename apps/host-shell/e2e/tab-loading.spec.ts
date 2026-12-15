import { expect, test, type Page } from '@playwright/test';

// Không cho bộ nhớ đệm PWA trả gói này trước khi phép kiểm thả yêu cầu.
test.use({ serviceWorkers: 'block' });

async function holdPractice(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/PracticeHub-*.js', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/');
  const tab = page.locator('.tabbar a[href="/luyen-tap-chung"]');
  const loaded = page.waitForResponse('**/assets/PracticeHub-*.js');
  await tab.focus(); // chỉ tải trước, chưa có ý định điều hướng
  await expect(tab).not.toHaveAttribute('aria-busy');
  const rect = await tab.boundingBox();
  await tab.press('Enter');
  return { tab, rect, release, loaded };
}

for (const mode of ['normal', 'os', 'app']) {
  test(`Tab web: báo chờ không đổi vùng chạm hoặc tab hiện tại (${mode})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: mode === 'os' ? 'reduce' : 'no-preference' });
    if (mode === 'app') await page.addInitScript(() => {
      localStorage.setItem('becutit.device', JSON.stringify({ state: { reducedMotion: true }, version: 1 }));
    });
    const { tab, rect, release } = await holdPractice(page);
    try {
      await expect(tab).toHaveAttribute('aria-busy', 'true');
      await expect(tab).toBeFocused();
      await expect(page.locator('.tabbar [aria-current]')).toHaveAttribute('href', '/');
      expect(await tab.boundingBox()).toEqual(rect);
      const ring = await tab.locator('.tab-icon').evaluate((icon) => {
        const css = getComputedStyle(icon, '::before');
        return { border: css.borderTopWidth, animated: css.animationName !== 'none' };
      });
      expect(ring).toEqual({ border: '2px', animated: mode === 'normal' });
    } finally { release(); }
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.tabbar [aria-busy]')).toHaveCount(0);
  });
}

test('Tab tải chậm không kéo người học khỏi tab mới', async ({ page }) => {
  // Tắt chuyển cảnh để xác định thứ tự điều hướng, không cần chờ theo số mili giây.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { release, loaded } = await holdPractice(page);
  const profile = page.locator('.tabbar a[href="/ho-so"]');
  try {
    await profile.tap();
    await expect(profile).toHaveAttribute('aria-current', 'page');
  } finally { release(); }
  const response = await loaded;
  await response.finished();
  await page.evaluate(async (url) => {
    await import(url);
    await new Promise(requestAnimationFrame);
  }, response.url());
  await expect(page).toHaveURL(/\/ho-so$/);
  await expect(page.locator('.tabbar [aria-busy]')).toHaveCount(0);
});
