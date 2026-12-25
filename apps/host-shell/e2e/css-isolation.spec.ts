import { expect, test, type Page } from '@playwright/test';
import { openChapters, openMore } from './path-sheets';

/**
 * Hồi quy CSS: `cu-social.css` (nạp lười khi mở Bạn bè/Cài đặt) từng đặt `.cu .panel{display:grid;…}` và
 * `.cu .panel>*{margin:0}` cho MỌI `.panel`, làm hộp thoại Chương/Thêm của Học nhảy lên góc trên-trái và
 * thẻ `.route-mock` của Văn hóa tràn ngang trên điện thoại.
 */
const nav = (page: Page) => page.getByRole('navigation', { name: 'Điều hướng chính' });

test('CSS Bạn bè không rò sang Học (Chương/Thêm) và Văn hóa khi đổi tab không tải lại', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'pixel-7', 'chỉ kiểm tra ở pixel-7');
  await page.addInitScript(() => {
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
    localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
      preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: true }
    } }));
  });

  // Bắt đầu ở Học để path.css nạp trước, rồi mở /ban-be bằng thanh tab (nạp cu-social.css sau) — đúng thứ tự
  // gây lỗi thật; từ /ban-be quay lại Học bằng thanh tab, không tải lại trang.
  await page.goto('/');
  await expect(page.locator('.ct-path')).toBeVisible();
  await page.evaluate(() => Reflect.set(window, '__noReload', true));

  await nav(page).getByRole('link', { name: 'Bạn bè', exact: true }).click();
  await expect(page).toHaveURL(/\/ban-be$/);
  await expect(page.locator('main').getByRole('heading', { level: 1, name: 'Bạn bè' })).toBeVisible();

  await nav(page).getByRole('link', { name: 'Học', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.ct-path')).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__noReload')), 'đổi tab phải không tải lại trang').toBe(true);

  const viewport = page.viewportSize()!;
  for (const open of [openChapters, openMore]) {
    const dialog = await open(page);
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x, 'hộp thoại không được dính mép trái').toBeGreaterThan(0);
    // Danh sách 10 chương cao hơn nửa màn, nên đo mép dưới; hộp Thêm vẫn phải gọn trong nửa dưới
    expect(viewport.height - box!.y - box!.height, 'hộp thoại phải bám mép dưới màn').toBeLessThanOrEqual(24);
    expect(box!.y, 'hộp thoại phải chừa mép trên').toBeGreaterThan(viewport.height / 4);
    if (open === openMore) expect(box!.y, 'hộp Thêm phải nằm ở nửa dưới màn').toBeGreaterThanOrEqual(viewport.height / 2);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  // Điều hướng nội bộ không tải lại trang (cùng cách app đi theo deep link).
  await page.evaluate(() => {
    window.history.pushState(null, '', '/van-hoa');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/\/van-hoa$/);
  await expect(page.locator('.route-mock').first()).toBeVisible();
  const { width, clientWidth } = await page.evaluate(() => {
    const el = document.querySelector('.route-mock')!;
    return { width: el.getBoundingClientRect().width, clientWidth: document.documentElement.clientWidth };
  });
  expect(width, 'thẻ .route-mock không rộng hơn khung nhìn').toBeLessThanOrEqual(clientWidth);
  expect(await page.evaluate(() => Reflect.get(window, '__noReload')), 'điều hướng pushState phải không tải lại trang').toBe(true);
});

/** Kiểu tính được của mọi phần tử trong <main> (DOM order) để so hai lần ghé khác nhau. */
async function mainStyleSnapshot(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const root = document.querySelector('main')!;
    const props = [
      'display', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
      'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
      'gap', 'row-gap', 'column-gap', 'text-align', 'font-size'
    ];
    const round = (n: number) => Math.round(n * 100) / 100;
    const els = [root, ...root.querySelectorAll('*')];
    return els.map((el) => {
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const out: Record<string, string | number> = { tag: el.tagName, cls: el.getAttribute('class') ?? '' };
      for (const p of props) out[p] = cs.getPropertyValue(p);
      out.width = round(rect.width);
      out.height = round(rect.height);
      return out;
    });
  });
}

const SNAPSHOT_ROUTES = ['/ho-so', '/hoi-thoai', '/luyen-tap-chung', '/xung-ho', '/van-hoa', '/phuong-ngu', '/tien-do'];

test('CSS Bạn bè không rò sang các màn khác sau khi ghé /ban-be', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'pixel-7', 'chỉ kiểm tra ở pixel-7');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
    localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
      preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: true }
    } }));
  });

  const go = (to: string) => page.evaluate((path) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, to);

  for (const route of SNAPSHOT_ROUTES) {
    // Mốc so là chính màn đó khi mở thẳng; chỉ ghé /ban-be nên khác biệt còn lại là do CSS Bạn bè.
    await page.goto(route);
    await expect(page.locator('main h1').first(), `${route} phải hiện tiêu đề`).toBeVisible();
    await page.waitForTimeout(250);
    const direct = await mainStyleSnapshot(page);

    await go('/ban-be');
    await expect(page).toHaveURL(/\/ban-be$/);
    await expect(page.locator('main').getByRole('heading', { level: 1, name: 'Bạn bè', exact: true })).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(new RegExp(`${route}$`));
    await expect(page.locator('main h1').first(), `${route} phải hiện lại sau khi ghé /ban-be`).toBeVisible();
    await page.waitForTimeout(250);
    const viaFriends = await mainStyleSnapshot(page);
    expect(viaFriends.length, `${route}: số phần tử đổi sau khi ghé /ban-be`).toBe(direct.length);
    const diffs: string[] = [];
    for (let i = 0; i < direct.length; i++) {
      const a = direct[i]!;
      const b = viaFriends[i]!;
      for (const key of Object.keys(a)) {
        if (a[key] !== b[key]) diffs.push(`#${i} ${a.tag}.${a.cls} ${key}: mở thẳng=${a[key]} ban-be=${b[key]}`);
      }
    }
    expect(diffs.slice(0, 20), `${route}: kiểu sau khi ghé /ban-be phải giống khi mở thẳng`).toEqual([]);
  }
});
