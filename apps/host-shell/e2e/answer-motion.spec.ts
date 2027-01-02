import { expect, test } from '@playwright/test';
import { traceIntroLetter, VI } from './lesson-helpers';

for (const mode of ['normal', 'app', 'os'] as const) {
  test(`đúng/sai (${mode}): phản hồi riêng, vẫn đọc và đi tiếp được ngay`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: mode === 'os' ? 'reduce' : 'no-preference' });
    if (mode === 'app') {
      await page.addInitScript(() => localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true } })));
    }
    await page.goto('/');
    await page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).click();
    const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const choices = page.getByRole('group', { name: VI.choices });
    const feedback = page.getByRole('status').filter({ has: page.locator('.answer-cue') });
    const actor = feedback.getByRole('img');

    await press(VI.teachNext);
    await choices.getByRole('button', { name: 'a', exact: true }).click();
    await expect(actor).toHaveAccessibleName(/khen/);
    await expect(actor).toHaveCSS('animation-name', mode === 'normal' ? 'cu-cheer' : 'none');
    await expect(feedback.locator('.answer-cue i')).toHaveCSS('animation-name', mode === 'normal' ? 'cu-win' : 'none');
    await press(VI.next);
    await traceIntroLetter(page, 'a');
    await press(VI.teachNext);
    await choices.getByRole('button').filter({ hasNotText: 'cá' }).first().click();
    await expect(actor).toHaveAccessibleName(/động viên/);
    await expect(actor).toHaveCSS('animation-name', mode === 'normal' ? 'cu-nod' : 'none');
    await expect(feedback).toContainText('Đáp án: “cá”');
    await expect(feedback).toContainText('Bạn sẽ làm lại câu này ở cuối bài.');
    await press(VI.next);
    await expect(actor).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Không nói được lúc này/ })).toBeEnabled();
  });
}
