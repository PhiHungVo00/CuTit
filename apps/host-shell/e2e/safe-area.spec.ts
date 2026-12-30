import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const topInset = 59;
const bottomInset = 34;

const screens = [
  { path: '/', title: 'Chào bạn!' },
  { path: '/luyen-tap-chung', title: 'Luyện tập' },
  { path: '/ban-be', title: 'Bạn bè' },
  { path: '/ho-so', title: 'Hồ sơ' },
  { path: '/hoi-thoai', title: /Cu Tít/, height: 550, gap: 0, head: '.shell-main .chat-strip' },
];

for (const { path, title, height, gap = 14, head = '.shell-main .app-head' } of screens) {
  test(`${path} cộng lề an toàn đúng một lần`, async ({ page }) => {
    if (height) await page.setViewportSize({ width: 393, height });
    await page.goto(path);
    await expect(page.locator('#view-title')).toHaveText(title);
    const header = page.locator(head).first();
    const study = page.locator('.shell-main .tab-study > a');
    const tabs = page.getByRole('navigation', { name: 'Điều hướng chính' });
    await expect(study).toBeVisible();
    const studyBefore = (await study.boundingBox())!;
    const before = (await header.boundingBox())!;
    const tabsBefore = (await tabs.boundingBox())!;
    expect(studyBefore.y).toBe(0);
    expect(studyBefore.height).toBeGreaterThanOrEqual(44);
    expect(before.y).toBe(studyBefore.y + studyBefore.height + gap);

    await page.locator('html').evaluate((root, insets) => {
      root.style.setProperty('--safe-top', `${insets.top}px`);
      root.style.setProperty('--safe-bottom', `${insets.bottom}px`);
    }, { top: topInset, bottom: bottomInset });
    await expect.poll(async () => (await study.boundingBox())?.y).toBe(studyBefore.y + topInset);
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(before.y + topInset);
    await expect.poll(async () => (await tabs.boundingBox())?.y).toBe(tabsBefore.y - bottomInset);

    await page.locator('html').evaluate((root) => {
      root.style.setProperty('--safe-top', '0px');
      root.style.setProperty('--safe-bottom', '0px');
    });
    await expect.poll(() => study.boundingBox()).toEqual(studyBefore);
    await expect.poll(() => header.boundingBox()).toEqual(before);
    await expect.poll(() => tabs.boundingBox()).toEqual(tabsBefore);
  });
}

test('dải ngoại tuyến chỉ chừa vùng an toàn một lần trên khung rộng', async ({ context, page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto('/');
  const header = page.locator('.shell-main .app-head');
  const study = page.locator('.shell-main .tab-study > a');
  await expect(study).toBeVisible();
  const initialStudy = (await study.boundingBox())!;
  expect(initialStudy.y).toBe(0);
  await expect.poll(async () => (await header.boundingBox())?.y).toBe(initialStudy.height + 28);
  await context.setOffline(true);
  const banner = page.locator('.offline-banner').filter({ hasText: /^Đang ngoại tuyến/ });
  await expect(banner).toBeVisible();
  const studyBefore = (await study.boundingBox())!;
  const headBefore = (await header.boundingBox())!;
  await page.locator('html').evaluate((root, top) => root.style.setProperty('--safe-top', `${top}px`), topInset);
  await expect.poll(async () => (await study.boundingBox())?.y).toBe(studyBefore.y + topInset);
  await expect.poll(async () => (await header.boundingBox())?.y).toBe(headBefore.y + topInset);
});

test('hộp lịch sử trò chuyện toàn màn giữ nội dung trong vùng an toàn', async ({ page }) => {
  await page.goto('/hoi-thoai');
  await page.getByRole('button', { name: 'Lịch sử trò chuyện' }).click();
  const dialog = page.getByRole('dialog', { name: 'Lịch sử trò chuyện' });
  await expect(dialog).toHaveCSS('padding-top', '16px');
  await expect(dialog).toHaveCSS('padding-bottom', '24px');
  await page.locator('html').evaluate((root, insets) => {
    root.style.setProperty('--safe-top', `${insets.top}px`);
    root.style.setProperty('--safe-bottom', `${insets.bottom}px`);
  }, { top: topInset, bottom: bottomInset });
  await expect(dialog).toHaveCSS('padding-top', `${16 + topInset}px`);
  await expect(dialog).toHaveCSS('padding-bottom', `${24 + bottomInset}px`);
});

test.describe('màn chào lần đầu', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('hộp chào, hướng dẫn toàn màn và bài học tránh vùng an toàn', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 550 });
    await page.goto('/');
    const welcome = page.getByRole('dialog', { name: 'Chào bạn mới!' });
    await expect(welcome).toBeVisible();
    await page.locator('html').evaluate((root, insets) => {
      root.style.setProperty('--safe-top', `${insets.top}px`);
      root.style.setProperty('--safe-bottom', `${insets.bottom}px`);
    }, { top: topInset, bottom: bottomInset });
    const box = (await welcome.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(topInset + 12);
    expect(box.y + box.height).toBeLessThanOrEqual(550 - bottomInset - 12);

    await welcome.getByRole('button', { name: 'Xem hướng dẫn' }).click();
    const tip = page.locator('.spotlight-tip');
    await expect(tip.getByRole('button', { name: 'Bỏ qua' })).toBeVisible();
    await expect.poll(async () => (await tip.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(topInset);
    const tipBox = (await tip.boundingBox())!;
    expect(tipBox.y + tipBox.height).toBeLessThanOrEqual(550 - bottomInset);
    await tip.getByRole('button', { name: 'Bỏ qua' }).click();

    await page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).click();
    await page.locator('dialog[data-tour-id="bai-hoc"]').getByRole('button', { name: 'Bỏ qua' }).click();
    const header = page.locator('.shell-main .app-head');
    await expect(header).toBeVisible();
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(14 + topInset);
    await page.locator('html').evaluate((root) => root.style.setProperty('--safe-top', '0px'));
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(14);
  });
});
