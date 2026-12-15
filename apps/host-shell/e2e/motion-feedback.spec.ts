import { expect, test } from '@playwright/test';

for (const preference of ['mặc định', 'công tắc trong app', 'hệ điều hành'] as const) {
  test(`phản hồi đưa Tiếp vào màn hình và tôn trọng giảm chuyển động: ${preference}`, async ({ page }) => {
    const reduce = preference !== 'mặc định';
    await page.emulateMedia({ reducedMotion: preference === 'hệ điều hành' ? 'reduce' : 'no-preference' });
    await page.addInitScript(() => {
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (this.classList.contains('ct-feedback') && typeof options === 'object') {
          this.setAttribute('data-qa-scroll', options.behavior ?? 'auto');
        }
        return original.call(this, options);
      };
    });
    if (preference === 'công tắc trong app') {
      await page.goto('/cai-dat/chuyen-dong');
      await page.getByRole('switch', { name: 'Giảm chuyển động' }).click();
    }
    await page.goto('/bai-hoc/u1l1');
    if (preference === 'công tắc trong app') await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
    else await expect(page.locator('html')).not.toHaveAttribute('data-reduced-motion', 'true');
    const lesson = page.locator('section[aria-labelledby="ct-ex-q"]');
    const choices = lesson.getByRole('group', { name: 'Lựa chọn' });
    await expect(lesson).toBeVisible();
    for (let i = 0; i < 6 && !(await choices.isVisible()); i++) {
      const continueButton = lesson.getByRole('button', { name: 'Tiếp tục', exact: true });
      const skip = lesson.getByRole('button', { name: /Không (nghe|nói) được lúc này/ });
      if (await continueButton.isVisible()) await continueButton.click();
      else if (await skip.isVisible()) await skip.click();
      else break;
    }
    await choices.getByRole('button').first().click();
    const feedback = lesson.locator('.ct-feedback');
    await expect(feedback).toHaveAttribute('data-qa-scroll', reduce ? 'instant' : 'smooth');
    const reaction = feedback.locator('.reaction');
    if (reduce) await expect(reaction).toHaveCSS('animation-name', 'none');
    else await expect(reaction).toHaveCSS('animation-name', 'cu-soft-response');
    const next = feedback.getByRole('button', { name: 'Tiếp →' });
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click();
    await expect(feedback).toHaveCount(0);
  });
}
