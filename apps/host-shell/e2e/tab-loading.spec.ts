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
  await expect(page.getByRole('heading', { name: 'Hồ sơ', level: 1 })).toBeVisible();
  await expect(page.locator('.tabbar [aria-busy]')).toHaveCount(0);
});

test.describe('Thông báo nhỏ khi mở màn hình lâu', () => {
  const notice = (page: Page) => page.locator('.nav-delay');

  for (const signal of ['unknown', '2g', 'high-rtt']) {
    test(`đợi đủ lâu và nói đúng tín hiệu kết nối (${signal})`, async ({ page }) => {
      await page.addInitScript((type) => {
        const net = type === 'high-rtt' ? { effectiveType: '3g', rtt: 1500 } : { effectiveType: type };
        Object.defineProperty(navigator, 'connection', { value: type === 'unknown' ? undefined : net });
      }, signal);
      const { tab, rect, release } = await holdPractice(page);
      try {
        await expect(notice(page)).toBeEmpty();
        await expect(notice(page)).toHaveText(signal === 'unknown' ? 'Đang mở màn hình…' : 'Mạng chậm · Đang mở…');
        await expect(notice(page)).toHaveAttribute('aria-live', 'polite');
        await expect(notice(page).locator('span')).toHaveCSS('pointer-events', 'none');
        await expect(tab).toBeFocused();
        expect(await tab.boundingBox()).toEqual(rect);
        await expect(page.locator('.tabbar [aria-current]')).toHaveAttribute('href', '/');
      } finally { release(); }
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await expect(notice(page)).toBeEmpty();
    });
  }

  test('màn mở nhanh hoặc bỏ ý định sớm không hiện thông báo sau đó', async ({ page }) => {
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('.nav-delay')?.textContent?.trim()) document.documentElement.dataset.qaDelay = 'true';
      }).observe(document, { childList: true, subtree: true });
    });
    const { tab, release } = await holdPractice(page);
    const home = page.locator('.tabbar a[href="/"]');
    try {
      await home.click();
      await expect(tab).not.toHaveAttribute('aria-busy');
    } finally { release(); }
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await page.waitForTimeout(900);
    await expect(page.locator('html')).not.toHaveAttribute('data-qa-delay');
  });

  test('đổi tab trong lúc thấy thông báo: dọn ngay, gói cũ không kéo lại', async ({ page }) => {
    const { release, loaded } = await holdPractice(page);
    const profile = page.locator('.tabbar a[href="/ho-so"]');
    try {
      await expect(notice(page)).not.toBeEmpty();
      await profile.tap();
      await expect(profile).toHaveAttribute('aria-current', 'page');
      await expect(notice(page)).toBeEmpty();
    } finally { release(); }
    const response = await loaded;
    await response.finished();
    await page.evaluate(async (url) => {
      await import(url);
      await new Promise(requestAnimationFrame);
    }, response.url());
    await expect(page).toHaveURL(/\/ho-so$/);
    await expect(notice(page)).toBeEmpty();
  });

  test('bị mất mạng: dọn thông báo nhỏ, giữ dòng ngoại tuyến và nút thử lại của màn lỗi', async ({ page, context }) => {
    let fail!: () => void;
    const wait = new Promise<void>((resolve) => { fail = resolve; });
    await page.route('**/assets/PracticeHub-*.js', async (route) => {
      await wait;
      await route.abort('internetdisconnected');
    });
    await page.goto('/');
    await page.locator('.tabbar a[href="/luyen-tap-chung"]').tap();
    try {
      await expect(notice(page)).not.toBeEmpty();
      await context.setOffline(true);
      await expect(page.locator('.offline-banner')).toBeVisible();
      await expect(notice(page)).toBeEmpty();
    } finally { fail(); }
    await expect(page.getByRole('alert')).toContainText('Không tải được màn hình');
    await expect(page.getByRole('button', { name: 'Thử lại', exact: true })).toBeVisible();
    await expect(notice(page)).toBeEmpty();
    await context.setOffline(false);
  });
});
