import { expect, test } from '@playwright/test';

type SoundWindow = Window & { ctBgm?: HTMLMediaElement };

test('nhạc nền chờ cử chỉ thật, mở được từ bàn phím và vẫn tôn trọng công tắc', async ({ page }) => {
  await page.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.includes('/audio/nhac/')) (window as SoundWindow).ctBgm = this;
      return nativePlay.call(this);
    };
  });
  const state = () => page.evaluate(() => {
    const music = (window as SoundWindow).ctBgm;
    if (music) return { playing: !music.paused && music.currentTime > 0, volume: music.volume };
    return null;
  });
  await page.goto('/');
  const entry = page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ });
  await expect(entry).toBeVisible();
  expect(await state()).toBeNull();
  await entry.press('Enter');
  await expect(page).toHaveURL(/\/bai-hoc\/u0al1$/);
  await expect.poll(state).toEqual({ playing: true, volume: 0.35 });

  await page.goto('/cai-dat/am-thanh');
  const toggle = page.getByRole('switch', { name: 'Nhạc nền' });
  await expect(toggle).toBeChecked();
  await toggle.press('Space');
  await expect(toggle).not.toBeChecked();
  await expect.poll(async () => (await state())?.playing ?? false).toBe(false);
  await toggle.press('Space');
  await expect(toggle).toBeChecked();
  await expect.poll(state).toEqual({ playing: true, volume: 0.35 });
});

test('bật lại nhạc khi lượt phát cũ vừa bị nút tắt hủy', async ({ page }) => {
  await page.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const played = nativePlay.call(this);
      if (this.src.includes('/audio/nhac/')) {
        (window as SoundWindow).ctBgm = this;
        void played.catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') {
            document.documentElement.dataset.bgmPausedWhileLoading = 'true';
          }
        });
      }
      return played;
    };
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/audio/nhac/*.ogg', async (route) => {
    await held;
    await route.continue().catch(() => { /* Play trước bị hủy khi công tắc tắt. */ });
  });
  try {
    await page.goto('/cai-dat/am-thanh');
    const toggle = page.getByRole('switch', { name: 'Nhạc nền' });
    await expect(toggle).toBeChecked();
    await toggle.focus();
    await page.keyboard.down('Space'); // nạp nhạc; Space chưa nhấc nên checkbox chưa đổi
    await expect.poll(() => page.evaluate(() => !!(window as SoundWindow).ctBgm)).toBe(true);
    await page.keyboard.up('Space');
    await expect(toggle).not.toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-bgm-paused-while-loading', 'true');
    await expect.poll(() => page.evaluate(() => (window as SoundWindow).ctBgm?.paused)).toBe(true);
    release();
    await toggle.press('Space');
    await expect(toggle).toBeChecked();
    await expect.poll(() => page.evaluate(() => {
      const music = (window as SoundWindow).ctBgm;
      return !!music && !music.paused && music.currentTime > 0;
    })).toBe(true);
  } finally {
    release();
  }
});
