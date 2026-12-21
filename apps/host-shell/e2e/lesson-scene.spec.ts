import { expect, test } from '@playwright/test';
import { solveFirstIntroLesson, VI } from './lesson-helpers';

for (const mode of ['normal', 'app', 'os'] as const) {
  test(`cảnh bài học (${mode}): chuyển câu không phát lại, rời tổng kết không phải chờ`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: mode === 'os' ? 'reduce' : 'no-preference' });
    if (mode === 'app') {
      await page.addInitScript(() => localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true } })));
    }
    await page.goto('/');
    const start = page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ });
    await start.click();

    const actor = page.locator('header .ct-scene span');
    await expect(actor).toHaveCSS('animation-name', mode === 'normal' ? 'ct-greet' : 'none');
    const entry = await actor.elementHandle();
    await page.getByRole('button', { name: VI.teachNext, exact: true }).click();
    expect(await entry.evaluate((el) => el.isConnected)).toBe(true);
    await expect(page.locator('.lesson-paper .ex')).toHaveCSS('animation-name', mode === 'normal' ? 'cu-arrive' : 'none');
    await page.locator('.q-top button').click();
    // Lộ trình biết bài đang dở: nút chính thành “Làm tiếp bài đang dở”
    const resume = page.getByRole('link', { name: /Làm tiếp bài đang dở/ });
    await expect(page.getByText(/Đang làm dở: xong 0\/\d+ câu/)).toBeVisible();
    await resume.click();
    // thoát giữa bài rồi vào lại: làm tiếp từ câu sau thẻ dạy đã xem, không bắt đầu lại
    await expect(page.getByRole('group', { name: VI.choices })).toBeVisible();
    await expect(page.getByRole('button', { name: VI.teachNext, exact: true })).toHaveCount(0);
    await solveFirstIntroLesson(page);
    const scene = page.locator('.celebrate .ct-scene');
    await expect(scene).toBeVisible();
    if (mode === 'normal') {
      await expect(scene.locator('span')).toHaveCSS('animation-name', /ct-(leap|greet)/);
    } else {
      await expect(scene.locator('span')).toHaveCSS('animation-name', 'none');
      await expect(scene.locator('img').first()).toHaveCSS('opacity', '1');
      await expect(page.getByTestId('xp-final')).toHaveText(await page.getByTestId('xp-final').getAttribute('aria-label') ?? '');
    }
    await page.getByRole('link', { name: 'Về lộ trình' }).click();
    await expect(scene).toHaveCount(0);
    await expect(page.locator('a[aria-current="step"]')).toHaveAttribute('href', '/bai-hoc/u0al2');
  });
}
