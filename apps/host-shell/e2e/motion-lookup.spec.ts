import { expect, test, type Page } from '@playwright/test';

async function observeMotion(page: Page, mode: 'normal' | 'app' | 'os') {
  await page.emulateMedia({ reducedMotion: mode === 'os' ? 'reduce' : 'no-preference' });
  await page.addInitScript((preference) => {
    if (preference === 'app') localStorage.setItem('becutit.device', JSON.stringify({ state: { reducedMotion: true }, version: 1 }));
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options?: boolean | ScrollIntoViewOptions) {
      if (typeof options === 'object') this.setAttribute('data-qa-scroll', `${options.block}:${options.behavior}`);
      return scroll.call(this, options);
    };
  }, mode);
}

for (const mode of ['normal', 'app', 'os'] as const) {
  const behavior = mode === 'normal' ? 'smooth' : 'instant';

  test(`thẻ nguồn văn hoá giữ giữa khung, bộ lọc và focus (${mode})`, async ({ page }) => {
    await observeMotion(page, mode);
    await page.route('**/v1/**', (route) => route.abort('internetdisconnected'));
    await page.goto('/van-hoa');
    await page.getByRole('searchbox').fill('cam dua');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await page.getByLabel('Câu hỏi về văn hóa').fill('Ngày Tết trẻ em được lì xì không?');
    await page.getByRole('button', { name: 'Hỏi', exact: true }).click();
    const source = page.getByRole('status').getByRole('button', { name: 'Lì xì đầu năm' });
    await source.press('Enter');
    const card = page.getByRole('listitem').filter({ hasText: 'Lì xì đầu năm' });
    await expect(card).toHaveClass(/\bhit\b/);
    await expect(card).toHaveAttribute('data-qa-scroll', `center:${behavior}`);
    await expect(card).toBeInViewport();
    await expect(page.getByRole('searchbox')).toHaveValue('');
    await expect(source).toBeFocused();
    await page.getByRole('button', { name: 'Rút một thẻ chuyện' }).press('Enter');
    await expect(page.locator('li.hit')).toHaveAttribute('data-qa-scroll', `center:${behavior}`);
  });

  test(`lỗi micro hiện trong khung mà không ép cuộn mượt (${mode})`, async ({ page }) => {
    await observeMotion(page, mode);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Test: không cho phép', 'NotAllowedError'); };
    });
    await page.goto('/phat-am');
    const tone = page.getByRole('radio', { checked: true });
    await tone.press('ArrowRight');
    await expect(tone).toBeFocused();
    await page.getByRole('button', { name: 'Bắt đầu ghi âm' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toBeInViewport();
    await expect(alert.locator('..').locator(':scope > [aria-hidden="true"][data-qa-scroll]')).toHaveAttribute('data-qa-scroll', `nearest:${behavior}`);
  });
}
