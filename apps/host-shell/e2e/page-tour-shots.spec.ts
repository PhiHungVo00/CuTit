import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { WELCOME_SEEN_STATE } from './welcome-state';

const output = resolve(import.meta.dirname, '../../../docs/anh-duyet/2026-12-30/chieu-sang');
const tours = {
  hoc: '/',
  'luyen-tap-chung': '/luyen-tap-chung',
  'hoi-thoai': '/hoi-thoai',
  'ban-be': '/ban-be',
  'ho-so': '/ho-so',
  'on-tap': '/on-tap',
  'phat-am': '/phat-am',
  'ghep-cau': '/ghep-cau',
  'xung-ho': '/xung-ho',
  'nhap-vai': '/nhap-vai',
  'bai-hoc': '/bai-hoc/u0al1'
};

async function captureTour(page: Page, id: keyof typeof tours, device: string) {
  await page.goto('/huong-dan');
  await page.locator(`.guide-tours a[href="${tours[id]}"]`).click();
  const tour = page.locator(`dialog[data-tour-id="${id}"][open]`);
  await expect(tour.locator('.spotlight-hole')).toBeVisible();
  const count = tour.locator('.spotlight-count');
  if (id === 'hoc') await expect(count).toHaveText('Bước 1 / 7');
  const total = Number((await count.textContent())?.split('/')[1]);
  expect(total).toBeGreaterThanOrEqual(2);
  for (let step = 1; step <= total; step++) {
    await expect(count).toHaveText(`Bước ${step} / ${total}`);
    await expect(tour.locator('.spotlight-hole')).toBeVisible();
    await page.screenshot({ path: resolve(output, `${device}-${id}-${step}.png`), animations: 'disabled' });
    const label = step === total ? 'Xong' : 'Tiếp';
    await tour.getByRole('button', { name: label, exact: true }).click();
  }
  await expect(tour).toHaveCount(0);
}

for (const id of Object.keys(tours) as Array<keyof typeof tours>) {
  test(`ảnh duyệt Pixel 7 · ${id}`, async ({ page }, info) => {
    test.skip(process.env.CUTIT_TOUR_SHOTS !== '1' || info.project.name !== 'pixel-7', 'Chỉ chạy khi chụp ảnh duyệt');
    await captureTour(page, id, 'pixel-7');
  });
}

for (const id of ['hoc', 'hoi-thoai', 'phat-am'] as const) {
  test(`ảnh duyệt desktop 1280 · ${id}`, async ({ browser, baseURL }, info) => {
    test.skip(process.env.CUTIT_TOUR_SHOTS !== '1' || info.project.name !== 'pixel-7', 'Chỉ chạy khi chụp ảnh duyệt');
    const context = await browser.newContext({
      baseURL, storageState: WELCOME_SEEN_STATE, locale: 'vi-VN',
      viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce'
    });
    try {
      await captureTour(await context.newPage(), id, 'desktop');
    } finally {
      await context.close();
    }
  });
}
