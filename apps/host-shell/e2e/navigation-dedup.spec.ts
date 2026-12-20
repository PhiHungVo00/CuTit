import { expect, test } from '@playwright/test';
import { openMore } from './path-sheets';
import { WELCOME_SEEN_STATE } from './welcome-state';

test('360 px: một lối vào chính, các màn đích và link cũ vẫn mở', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'ca này đặt khung 360 px riêng');
  const context = await browser.newContext({ baseURL, locale: 'vi-VN', viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', storageState: WELCOME_SEEN_STATE });
  try {
    const page = await context.newPage();
    const main = page.locator('main');
    await page.goto('/ho-so');
    await expect(main.locator('header a[href="/cai-dat"]')).toBeVisible();
    await expect(main.locator('a[href="/cai-dat"]')).toHaveCount(1);
    await expect(main.locator('a[href="/cai-dat/quyen-rieng-tu"]')).toHaveCount(0);
    await expect(main.locator('a[href="/bat-dau"], a[href="/ban-be"]')).toHaveCount(0);
    await expect(main.locator('a[href="/tro-giup"]')).toHaveCount(1);
    await expect(main.locator('a[href="/tien-do"]')).toHaveCount(3);
    await expect(main.getByText('Chuỗi ngày', { exact: true })).toBeVisible();
    await expect(main.getByText('Phút học', { exact: true })).toBeVisible();
    await main.getByRole('link', { name: 'Cài đặt', exact: true }).click();
    await expect(page).toHaveURL(/\/cai-dat$/);
    await main.getByRole('link', { name: /^Quyền riêng tư/ }).click();
    await expect(page).toHaveURL(/\/cai-dat\/quyen-rieng-tu$/);
    await expect(main.getByRole('heading', { name: 'Quyền riêng tư', exact: true })).toBeVisible();
    await page.goto('/tuy-chinh');
    await expect(page).toHaveURL(/\/cai-dat$/);

    await page.goto('/tien-do');
    await expect(main.getByRole('heading', { name: 'Phút học 7 ngày qua' })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Nhịp học của bạn' })).toBeVisible();
    await expect(main.locator('.sample-record')).toHaveCount(4);
    await expect(main.getByRole('heading', { name: 'Độ chính xác theo kỹ năng' })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Ôn tập ngắt quãng' })).toBeVisible();
    await expect(main.locator('a[href="/cai-dat"], a[href="/luyen-tap"], a[href="/phuong-ngu"]')).toHaveCount(0);
    await expect(main.locator('a[href="/luyen-tap-chung"]')).toHaveCount(1);
    await expect(main.locator('a[href="/bat-dau"]')).toHaveCount(1);

    await page.goto('/');
    await expect(main.locator('.tab-study a[href="/tien-do"]')).toBeVisible();
    await expect(main.locator('.ct-shortcuts a[href="/on-tap"]')).toBeVisible();
    const more = await openMore(page);
    await expect(more.locator('a[href="/xung-ho"], a[href="/phuong-ngu"]')).toHaveCount(0);
    await expect(more.locator('a[href="/bat-dau"]')).toHaveCount(1);
    await expect(more.getByRole('button', { name: 'Miền khác nói thế nào?' })).toHaveCount(0);
    await more.getByRole('button', { name: 'Đóng' }).click();
    await page.getByRole('navigation').getByRole('link', { name: 'Luyện tập' }).click();
    await expect(main.locator('a[href="/on-tap"]')).toBeVisible();
    await main.getByRole('link', { name: 'Mở: Phương ngữ' }).click();
    await expect(page).toHaveURL(/\/phuong-ngu$/);
    await main.getByText('Miền khác nói thế nào?', { exact: true }).click();
    const table = main.getByRole('table', { name: 'Miền khác nói thế nào?' });
    await expect(table.getByRole('columnheader')).toHaveCount(3);
    const first = await table.getByRole('row').nth(1).innerText();
    await main.getByLabel('Chương', { exact: true }).selectOption({ value: 'u2' });
    await expect(table.getByRole('row').nth(1)).not.toHaveText(first);
    await main.getByRole('link', { name: 'Luyện tập', exact: true }).click();
    await main.getByRole('link', { name: 'Mở: Cách xưng hô' }).click();
    await expect(page).toHaveURL(/\/xung-ho$/);
    await expect(main.getByRole('heading', { name: 'Cách xưng hô' })).toBeVisible();
    await page.goto('/bat-dau');
    await expect(main.getByRole('heading', { name: 'Bắt đầu', exact: true })).toBeVisible();

    for (const [route, title] of [['/ban-be', 'Bạn bè'], ['/luyen-tap', 'Luyện tập theo câu']]) {
      await page.goto(route);
      await expect(main.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(main.locator('.tab-study')).toHaveCount(route === '/ban-be' ? 1 : 0);
    }
    if (process.env.VITE_CHAT_ENABLED === 'true') {
      await page.goto('/tin-nhan');
      await expect(main.getByRole('heading', { name: 'Tin nhắn', exact: true })).toBeVisible();
      await expect(main.locator('.tab-study, header .streak-button')).toHaveCount(0);
    }
  } finally {
    await context.close();
  }
});
