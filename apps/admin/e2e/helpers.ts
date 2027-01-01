import type { Locator, Page } from '@playwright/test';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Khớp tên nút menu kèm (hoặc không kèm) nhãn số đếm đỏ. */
export function navButtonName(label: string, lang: 'vi' | 'en' = 'vi'): RegExp {
  const escaped = escapeRegex(label);
  const badge = lang === 'vi'
    ? '(?: (?:Hơn )?\\d+ việc cần xem)?'
    : '(?: (?:More than )?\\d+ items needing attention)?';
  return new RegExp(`^${escaped}${badge}$`);
}

export function navMenu(page: Page): Locator {
  return page.locator('#ops-nav');
}

export async function ensureMenuOpen(page: Page): Promise<void> {
  await page.locator('#ops-rail-drawer').waitFor({ state: 'attached' });
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
  }
}

/**
 * Điều hướng theo cây menu mới: mục cấp 1 -> thẻ cấp 2 -> chế độ xem cấp 3.
 * Nếu mục cấp 1 đang mở sẵn thì không bấm lại để tránh rời màn đang sửa dở.
 */
export async function openNav(
  page: Page,
  section: string,
  tab?: string,
  sub?: string,
  lang: 'vi' | 'en' = 'vi',
): Promise<void> {
  await ensureMenuOpen(page);
  const nav = navMenu(page);
  const secBtn = nav.getByRole('button', { name: navButtonName(section, lang) });
  const expanded = await secBtn.getAttribute('aria-expanded');
  if (!tab || expanded !== 'true') {
    await secBtn.click();
  }
  if (tab) {
    await ensureMenuOpen(page);
    await nav.getByRole('button', { name: navButtonName(tab, lang) }).click();
  }
  if (sub) {
    const subNavLabel = lang === 'vi' ? 'Chế độ xem trong trang' : 'Views in this page';
    await page.getByRole('navigation', { name: subNavLabel })
      .getByRole('button', { name: sub, exact: true })
      .click();
  }
}
