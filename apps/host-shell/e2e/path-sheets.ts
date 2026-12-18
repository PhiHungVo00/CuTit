import type { Page } from '@playwright/test';

export async function openMore(page: Page, en = false) {
  const name = en ? 'More' : 'Thêm';
  await page.getByRole('button', { name, exact: true }).click();
  return page.getByRole('dialog', { name, exact: true });
}

export async function openBadges(page: Page, en = false) {
  const name = en ? 'Badges & reminders' : 'Huy hiệu & nhắc học';
  const more = await openMore(page, en);
  await more.getByRole('button', { name }).click();
  return page.getByRole('dialog', { name });
}

export async function openChapters(page: Page) {
  await page.getByRole('button', { name: /^Chương \d/ }).click();
  return page.getByRole('dialog', { name: 'Chương', exact: true });
}
