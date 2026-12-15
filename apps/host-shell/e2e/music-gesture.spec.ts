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
  await expect(page).toHaveURL(/\/bai-hoc\/u1l1$/);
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
