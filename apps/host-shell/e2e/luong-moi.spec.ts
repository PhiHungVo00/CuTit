import { expect, test } from '@playwright/test';
import { openMore } from './path-sheets';

test('cùng thanh Chuỗi ngày + XP ở năm tab gốc, không ở màn tập trung', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('flow-test')) return;
    localStorage.setItem('flow-test', '1');
    const today = new Date();
    const day = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
    localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: { xpByDay: { [day]: 27 } } }));
  });
  await page.goto('/');
  const top = page.locator('.tab-study');
  const rail = page.getByRole('navigation', { name: 'Điều hướng chính' });
  for (const [path, title] of [['/', 'Chào bạn!'], ['/luyen-tap-chung', 'Luyện tập'], ['/hoi-thoai', 'Bé Cu Tít'], ['/ban-be', 'Bạn bè'], ['/ho-so', 'Hồ sơ']]) {
    if (path !== '/') await rail.locator(`a[href="${path}"]`).click();
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    await expect(top.getByRole('link', { name: 'Xem tiến độ: 1 ngày 27 XP' })).toBeVisible();
    await expect(top).toHaveCount(1);
    await expect(page.locator('header .streak-button')).toHaveCount(0);
    expect((await top.getByRole('link').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await top.getByRole('link').click();
  await expect(page).toHaveURL(/\/tien-do$/);
  await expect(top).toHaveCount(0);
  for (const path of ['/bai-hoc/u1l1', '/goi-thoai', '/nhap-vai']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(top).toHaveCount(0);
  }
});

test('Trang Luyện: mở Văn hóa từ Tra cứu và quay lại đúng tab', async ({ page }) => {
  await page.goto('/luyen-tap-chung');
  const card = page.getByRole('heading', { name: 'Cẩm nang văn hóa' }).locator('..');
  await expect(card).toContainText('TRA CỨU');
  await card.getByRole('link', { name: /Mở/ }).click();
  await expect(page).toHaveURL(/\/van-hoa$/);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Luyện tập' })).toHaveAttribute('aria-current', 'page');
  await page.locator('main').getByRole('link', { name: /Luyện tập/ }).click();
  await expect(page).toHaveURL(/\/luyen-tap-chung$/);
});

test('Hồ sơ → số liệu, Trợ giúp, phát lại đủ 6 bước trên máy đã học', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: { profile: { onboarded: true, level: 2, skipIntro: true } } }));
    localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: { lessonsDone: 1 } }));
    const d = new Date();
    const day = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, lastHomeReminderDay: day, reducedMotion: true } }));
  });
  await page.goto('/ho-so');
  await page.getByRole('list', { name: 'Số liệu của bạn' }).getByText('Phút học').click();
  await expect(page).toHaveURL(/\/tien-do$/);
  await page.goBack();
  await page.getByRole('link', { name: /Trợ giúp & góp ý/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Trợ giúp & góp ý' })).toBeVisible();
  await expect(page.locator('main a[href="/gop-y"]')).toHaveText('Góp ý');
  const heights = await page.locator('main .setting-list a').evaluateAll(links => links.map((link) => link.getBoundingClientRect().height));
  expect(heights).toHaveLength(5);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(48);
  await page.getByRole('link', { name: 'Hướng dẫn sử dụng' }).click();
  await expect(page).toHaveURL(/\/huong-dan$/);
  await page.getByRole('link', { name: 'Về Trợ giúp & góp ý' }).click();
  await page.getByRole('link', { name: 'Xem lại giới thiệu' }).click();
  await expect(page).toHaveURL(/\/$/);
  const tour = page.locator('dialog.learner-spotlight');
  for (let i = 1; i <= 6; i++) {
    await expect(tour.getByText(`Bước ${i} / 6`)).toBeVisible();
    await tour.getByRole('button', { name: i < 6 ? 'Tiếp' : 'Xong', exact: true }).click();
  }
  await expect(tour).toHaveCount(0);
  await expect((await openMore(page)).locator('a[href="/bat-dau"]')).toHaveCount(0);
});

test('Cu Tít: một thanh đầu gọn, menu "+" gom lối tắt phụ, xin đồng ý trước khi gọi hoặc gửi ảnh', async ({ page }) => {
  const sends: { imageBase64?: string }[] = [];
  await page.route('**/v1/chat/turn', (route) => {
    sends.push(route.request().postDataJSON());
    return route.fulfill({ body: 'event: token\ndata: {"text":"Ảnh của bạn"}\n\nevent: done\ndata: {"mock":true}\n\n', contentType: 'text/event-stream' });
  });
  await page.goto('/camera');
  await expect(page).toHaveURL(/\/hoi-thoai$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.locator('.chat-sample')).toBeVisible();
  await expect(page.locator('.chat-hello-card')).toBeVisible();
  await expect(page.locator('.chat-pick')).toBeVisible();
  const quick = page.getByRole('group', { name: 'Tiện ích nhanh' });
  await expect(quick.getByRole('button', { name: 'Gửi ảnh' })).toBeVisible();
  await expect(quick.getByRole('button', { name: 'Học từ trong ảnh' })).toBeVisible();
  await expect(quick.getByRole('link', { name: 'Nhập vai' })).toHaveAttribute('href', '/nhap-vai');
  await expect(quick.getByRole('button', { name: 'Gọi Cu Tít' })).toBeVisible();
  const voiceCall = page.getByRole('button', { name: 'Gọi thường' });
  await expect(voiceCall).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gọi video' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lịch sử trò chuyện' })).toBeVisible();

  await voiceCall.click();
  const consent = page.getByRole('dialog');
  await expect(consent.getByRole('switch', { name: /giọng nói|micro/i })).toBeChecked();
  await consent.getByRole('button', { name: 'Để sau' }).click();
  await expect(page).toHaveURL(/\/hoi-thoai$/);

  await quick.getByRole('button', { name: 'Gửi ảnh' }).click();
  await expect(consent.getByRole('switch', { name: /ảnh|camera/i })).toBeChecked();
  await consent.getByRole('button', { name: 'Để sau' }).click();

  const more = page.getByRole('button', { name: 'Thêm tiện ích' });
  await more.click();
  const menu = page.getByRole('group', { name: 'Lối tắt trò chuyện' });
  await expect(menu.getByRole('link', { name: 'Nhập vai' })).toHaveAttribute('href', '/nhap-vai');
  await expect(menu.getByRole('button', { name: 'Học từ trong ảnh' })).toBeVisible();
  const sizes = await page.locator('.chat-tools button, .chat-bar :is(button, a, input), .chat-sample, .chat-chips button, .chat-actions :is(button, a)').evaluateAll((controls) =>
    controls.map((control) => {
      const { width, height } = control.getBoundingClientRect();
      return Math.min(width, height);
    })
  );
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
  expect(await page.locator('.chat-card').evaluate((card) => card.scrollWidth - card.clientWidth)).toBe(0);

  await menu.getByRole('button', { name: 'Chụp ảnh gửi Cu Tít' }).click();
  await expect(consent.getByRole('switch', { name: /ảnh|camera/i })).toBeChecked();
  await consent.getByRole('button', { name: 'Để sau' }).click();
  await expect(page.locator('input[type=file][capture]')).toHaveCount(0);
  expect(sends).toHaveLength(0);

  await more.click();
  await menu.getByRole('button', { name: 'Chụp ảnh gửi Cu Tít' }).click();
  const chooser = page.waitForEvent('filechooser');
  await consent.getByRole('button', { name: 'Đã hiểu, tiếp tục' }).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await (await chooser).setFiles({ name: 'anh-mau.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect.poll(() => sends.length).toBe(1);
  expect(sends[0].imageBase64).toMatch(/^\/9j\//);
  await expect(page).toHaveURL(/\/hoi-thoai$/);
});

test('không tải được thanh số liệu thì màn Học và các tab vẫn dùng được', async ({ page }) => {
  const unavailable = page.waitForEvent('requestfailed', (request) => /TabStudyBar-.*\.js/.test(request.url()));
  await page.route('**/assets/TabStudyBar-*.js', (route) => route.abort());
  await page.goto('/');
  await unavailable;
  await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
  await expect(page.getByTestId('xp')).toHaveCount(0);
  await page.getByRole('navigation').getByRole('link', { name: 'Luyện tập' }).click();
  await expect(page.getByRole('link', { name: 'Mở: Cẩm nang văn hóa' })).toBeVisible();
});
