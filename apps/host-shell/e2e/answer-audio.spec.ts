import { expect, test } from '@playwright/test';
import { traceIntroLetter, VI } from './lesson-helpers';

type SoundWindow = Window & { answerSounds?: string[] };

test('ngoại tuyến: chọn đúng và sai đều phát đúng một tiếng trước khi bấm Tiếp', async ({ page }) => {
  await page.addInitScript(() => {
    const heard: string[] = [];
    (window as SoundWindow).answerSounds = heard;
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const cue = this.src.match(/\/audio\/sfx\/(dung|sai)\.(ogg|mp3)$/)?.[1];
      // Quan sát âm thực sự chạy, không giả lập play() trả thành công.
      if (cue) this.addEventListener('playing', () => {
        if (!this.muted && this.volume > 0) heard.push(cue);
      }, { once: true });
      return nativePlay.call(this);
    };
  });
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'ngoại tuyến' })).toBeVisible();
  const heard = () => page.evaluate(() => (window as SoundWindow).answerSounds);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const choices = page.getByRole('group', { name: VI.choices });
  await page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).click();
  await press(VI.teachNext);
  await choices.getByRole('button', { name: 'a', exact: true }).click();
  await expect.poll(heard).toEqual(['dung']);
  await press(VI.next);
  await traceIntroLetter(page, 'a');
  await press(VI.teachNext);
  await choices.getByRole('button').filter({ hasNotText: 'cá' }).first().click();
  await expect.poll(heard).toEqual(['dung', 'sai']);
  await press(VI.next);
  await expect(page.getByRole('button', { name: /Không nói được lúc này/ })).toBeVisible();
  expect(await heard()).toEqual(['dung', 'sai']);
  // Chrome phát OGG; cả MP3 dự phòng cũng phải dùng được khi mất mạng.
  for (const name of ['dung', 'sai']) {
    expect(await page.evaluate(async (n) => (await fetch('/audio/sfx/' + n + '.mp3')).ok, name)).toBe(true);
  }
});
