import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function choose(page: Page, answer: string) {
  await page.getByRole('group', { name: 'Lựa chọn' }).getByRole('button', { name: answer, exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp →', exact: true }).click();
}

test('người mới học bài a và o có hình, trở về lộ trình sáng và giữ tiến độ', async ({ page }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'bài mẫu chạy trên Pixel 7');
  test.skip(!process.env.MEDIA_DIR || !process.env.E2E_INTRO_AUDIO_DIR, 'cần dựng gói tranh và âm thanh u0a trước');
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  await page.addInitScript(() => {
    localStorage.setItem('becutit.draftDialogues', '1');
    if (!localStorage.getItem('becutit.device')) {
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { theme: 'light', seenBubbleIntro: true, reducedMotion: true } }));
    }
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      return play.call(this).then(() => {
        if (this instanceof HTMLAudioElement && /^(blob:|https?:.*\/audio\/)/.test(this.currentSrc)) {
          const played = Number(document.documentElement.dataset.introPlayed ?? 0);
          document.documentElement.dataset.introPlayed = String(played + 1);
        }
      });
    };
  });

  await page.goto('/bat-dau');
  for (const option of ['Du lịch Việt Nam', 'English', 'Miền Nam']) {
    await page.getByText(option, { exact: true }).click();
    await page.getByRole('button', { name: 'Tiếp →', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Đúng, tôi mới bắt đầu' }).click();
  await expect(page.getByRole('heading', { name: 'Lộ trình A1', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const audioPack = page.waitForResponse((r) => r.url().endsWith('/audio/packs/u0a-north.json') && r.ok());
  const path = page.getByRole('region', { name: 'Lộ trình A1' });
  await expect(path.locator('a[href="/bai-hoc/u0al1"]')).toHaveAttribute('aria-current', 'step');
  await page.getByRole('link', { name: /Bắt đầu bài đầu tiên|Học tiếp/ }).click();
  await expect(page).toHaveURL(/\/bai-hoc\/u0al1$/);
  const { items } = await (await audioPack).json() as { items: Record<string, string> };
  expect(items.cá).toMatch(/^[0-9a-f]{64}$/);
  expect(items.bò).toMatch(/^[0-9a-f]{64}$/);

  for (const [vowel, word, picture] of [['a', 'cá', 'Con cá'], ['o', 'bò', 'Con bò']]) {
    await expect(page.getByRole('heading', { name: vowel, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await choose(page, vowel);
    const image = page.getByRole('img', { name: picture, exact: true });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    if (vowel === 'a') {
      const { violations } = await new AxeBuilder({ page }).include('main').analyze();
      expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
    }
    const root = page.locator('html');
    const previous = Number(await root.getAttribute('data-intro-played') ?? 0);
    await page.getByRole('button', { name: 'Nghe', exact: true }).click();
    await expect.poll(async () => Number(await root.getAttribute('data-intro-played') ?? 0)).toBeGreaterThan(previous);
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hình này là gì?' })).toBeVisible();
    await choose(page, word);
    await page.getByRole('button', { name: /Không nói được lúc này/ }).click();
  }

  await expect(page.getByRole('heading', { name: /^Xong bài/ })).toBeVisible();
  await page.getByRole('link', { name: 'Về lộ trình' }).click();
  const completed = page.getByRole('link', { name: /a và o.*Đã xong/ });
  await expect(completed).toBeVisible();
  await expect(path.locator('a[aria-current="step"]')).not.toHaveAttribute('href', '/bai-hoc/u0al1');
  await page.reload();
  await expect(completed).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
