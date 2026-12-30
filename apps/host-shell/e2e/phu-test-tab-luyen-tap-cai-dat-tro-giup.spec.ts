import { expect, test, type Page } from '@playwright/test';

/**
 * Phủ thêm các màn chưa có ca trình duyệt kiểm hành vi: tab Luyện tập chung (lối vào 8 cách luyện),
 * Cài đặt (mục lục 7 nhóm, đổi giao diện/phương ngữ/tốc độ/ngôn ngữ và lưu trên máy) và Trợ giúp (lối vào các trang con).
 * Không gọi dịch vụ ngoài; Gateway e2e thật chỉ dùng cho phiên khách có sẵn.
 */

const GROUPS = [
  { id: 'giao-dien', vi: 'Giao diện' },
  { id: 'ngon-ngu', vi: 'Ngôn ngữ' },
  { id: 'hoc', vi: 'Học' },
  { id: 'am-thanh', vi: 'Âm thanh' },
  { id: 'chuyen-dong', vi: 'Chuyển động' },
  { id: 'quyen-rieng-tu', vi: 'Quyền riêng tư' },
  { id: 'tai-khoan', vi: 'Tài khoản' }
] as const;

const readLocal = (page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);

test.describe('Tab Luyện tập chung /luyen-tap-chung', () => {
  test('thẻ chính dẫn tới Ôn tập; có đủ 7 cách luyện khác, mỗi thẻ mở đúng màn', async ({ page }) => {
    await page.goto('/luyen-tap-chung');
    await expect(page.getByRole('heading', { name: 'Luyện tập', exact: true }).first()).toBeVisible();
    await expect(page.locator('.feature-leaf')).toHaveCount(7);
    const targets = ['/phat-am', '/phong-thanh', '/luyen-tap', '/ghep-cau', '/phuong-ngu', '/xung-ho', '/van-hoa'];
    for (const path of targets) {
      await expect(page.locator(`.feature-leaf a[href="${path}"]`)).toHaveCount(1);
    }
    // Thẻ chính → Ôn tập hôm nay
    await page.locator('.practice-hero a[href="/on-tap"]').click();
    await expect(page).toHaveURL(/\/on-tap$/);
    await expect(page.getByRole('main')).toBeVisible();

    // Từng thẻ phụ mở đúng đường dẫn và vẽ được màn (không trắng, không khung lỗi)
    for (const path of targets) {
      await page.goto('/luyen-tap-chung');
      await page.locator(`.feature-leaf a[href="${path}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
      await expect(page.getByRole('alert').filter({ hasText: /lỗi|error/i })).toHaveCount(0);
    }
  });
});

test.describe('Cài đặt: mục lục và các nhóm', () => {
  test('mục lục có đủ 7 nhóm; mỗi nhóm mở trang con có tiêu đề riêng và nút quay lại mục lục', async ({ page }) => {
    await page.goto('/cai-dat');
    await expect(page.getByRole('heading', { name: 'Cài đặt', exact: true }).first()).toBeVisible();
    for (const g of GROUPS) {
      await expect(page.locator(`main a[href="/cai-dat/${g.id}"]`)).toHaveCount(1);
    }
    for (const g of GROUPS) {
      await page.goto('/cai-dat');
      await page.locator(`main a[href="/cai-dat/${g.id}"]`).click();
      await expect(page).toHaveURL(new RegExp(`/cai-dat/${g.id}$`));
      await expect(page.getByRole('heading', { name: g.vi, exact: true }).first()).toBeVisible();
      await page.getByRole('link', { name: /← Cài đặt/ }).click();
      await expect(page).toHaveURL(/\/cai-dat$/);
    }
  });

  test('nhóm lạ không trắng màn: trở về mục lục', async ({ page }) => {
    await page.goto('/cai-dat/khong-co-nhom-nay');
    await expect(page.getByRole('heading', { name: 'Cài đặt', exact: true }).first()).toBeVisible();
    await expect(page.locator('main a[href^="/cai-dat/"]')).toHaveCount(GROUPS.length);
  });

  test('Giao diện: chọn Tối lưu trên máy và còn sau khi tải lại', async ({ page }) => {
    await page.goto('/cai-dat/giao-dien');
    await page.getByRole('radio', { name: 'Tối' }).check();
    await expect(page.getByRole('radio', { name: 'Tối' })).toBeChecked();
    await expect.poll(async () => (await readLocal(page, 'becutit.device'))?.state?.theme).toBe('dark');
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Tối' })).toBeChecked();
    await page.getByRole('radio', { name: 'Sáng' }).check();
    await expect.poll(async () => (await readLocal(page, 'becutit.device'))?.state?.theme).toBe('light');
  });

  test('Học: đổi phương ngữ và tốc độ đọc được lưu vào tùy chỉnh người học', async ({ page }) => {
    await page.goto('/cai-dat/hoc');
    await page.getByRole('radio', { name: /Miền Nam/ }).check();
    await expect(page.getByRole('radio', { name: /Miền Nam/ })).toBeChecked();
    await expect.poll(async () => (await readLocal(page, 'becutit.learner'))?.state?.preferences?.dialect).toBe('south');
    const speed = page.locator('input[type="range"]').first();
    await speed.fill('1.5');
    await expect.poll(async () => (await readLocal(page, 'becutit.learner'))?.state?.preferences?.speed).toBe(1.5);
    await page.reload();
    await expect(page.getByRole('radio', { name: /Miền Nam/ })).toBeChecked();
    await expect(page.locator('input[type="range"]').first()).toHaveValue('1.5');
  });

  test('Ngôn ngữ: chuyển sang English đổi chữ giao diện ngay và lưu lại', async ({ page }) => {
    await page.goto('/cai-dat/ngon-ngu');
    await page.getByRole('radio', { name: 'English' }).check();
    await expect(page.getByRole('heading', { name: 'Language', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /← Settings/ })).toBeVisible();
    await expect.poll(async () => (await readLocal(page, 'becutit.learner'))?.state?.preferences?.uiLanguage).toBe('en');
    await page.getByRole('radio', { name: 'Tiếng Việt' }).check();
    await expect(page.getByRole('heading', { name: 'Ngôn ngữ', exact: true }).first()).toBeVisible();
  });
});

test.describe('Trợ giúp /tro-giup', () => {
  test('mỗi lối vào dẫn đúng màn: hướng dẫn, góp ý, tình trạng dịch vụ, điều khoản; có nút về Hồ sơ', async ({ page }) => {
    const links: [string, RegExp][] = [
      ['/huong-dan', /\/huong-dan$/],
      ['/gop-y', /\/gop-y$/],
      ['/tinh-trang', /\/tinh-trang$/],
      ['/dieu-khoan', /\/dieu-khoan$/]
    ];
    for (const [href, url] of links) {
      await page.goto('/tro-giup');
      await expect(page.locator(`main a[href="${href}"]`)).toHaveCount(1);
      await page.locator(`main a[href="${href}"]`).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('main')).toBeVisible();
    }
    await page.goto('/tro-giup');
    await page.locator('main a[href="/ho-so"]').first().click();
    await expect(page).toHaveURL(/\/ho-so$/);
  });
});
