import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signInSocialLearner, socialLearner, socialRequest } from './ban-be-helpers';

const solidPng = async (page: Page) => page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#97584c';
  g.fillRect(0, 0, 256, 256);
  return c.toDataURL('image/png').split(',')[1];
});
const pickCategory = (page: Page, name: string) => page.locator('.chibi-avatar-tab').filter({ hasText: new RegExp('^' + name + '$') }).click();
const pickOption = (page: Page, name: string) => page.locator('.chibi-avatar-option').filter({ hasText: new RegExp('^' + name + '$') }).click();

test('khách chạm ảnh → màn riêng, thử bằng bàn phím, quay lại mà không gửi', async ({ page, context }) => {
  const writes: string[] = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/v1/me/avatar') writes.push(r.method()); });
  await page.goto('/ho-so');
  await page.getByText('Sửa hồ sơ', { exact: true }).click();
  const edit = page.getByRole('link', { name: 'Tạo nhân vật' });
  await edit.click();
  await expect(page).toHaveURL(/\/ho-so\/nhan-vat$/);
  const preview = page.getByRole('img', { name: 'Xem trước nhân vật' });
  await expect(preview).toBeVisible();
  const before = await preview.getAttribute('src');
  await pickCategory(page, 'Tóc');
  await page.getByRole('radio', { name: 'Mái rối' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Mái lệch' })).toBeChecked();
  await expect(preview).not.toHaveAttribute('src', before!);
  await context.setOffline(true);
  await pickCategory(page, 'Khuôn mặt');
  await pickOption(page, 'Nháy mắt');
  await expect(page.getByRole('button', { name: 'Lưu làm ảnh đại diện' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/ho-so$/);
  await expect(preview).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('ảnh thường và xóa vẫn hoạt động; chibi chỉ thay ảnh sau khi lưu', async ({ page, context }) => {
  const username = 'chibi.' + randomBytes(5).toString('hex');
  await socialRequest('/v1/auth/register', 'POST', undefined, { username, password: 'mat-khau-e2e-9x' });
  await signInSocialLearner(page, username);
  const avatar = page.getByRole('region', { name: 'Bạn học tiếng Việt' });
  const editProfile = avatar.getByText('Sửa hồ sơ', { exact: true });
  await editProfile.click();
  await expect(avatar.getByRole('button', { name: 'Chọn ảnh' })).toBeEnabled();
  const response = (method: string) => page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/me/avatar' && r.request().method() === method);
  const beforePut = response('PUT');
  await avatar.locator('input[type=file]').setInputFiles({ name: 'qa.png', mimeType: 'image/png', buffer: Buffer.from(await solidPng(page), 'base64') });
  expect((await beforePut).status()).toBe(204);
  const savedImage = avatar.locator('img[data-profile-photo="true"]');
  await expect(savedImage).toBeVisible();
  const photoBytes = () => savedImage.evaluate(async el => {
    const bytes = await (await fetch((el as HTMLImageElement).src)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join(':');
  });
  const oldHash = await photoBytes();
  const open = async () => {
    const create = avatar.getByRole('link', { name: 'Tạo nhân vật' });
    if (!(await create.isVisible())) await editProfile.click();
    await create.click();
  };
  await open();
  const preview = page.getByRole('img', { name: 'Xem trước nhân vật' });
  const save = page.getByRole('button', { name: 'Lưu làm ảnh đại diện' });
  await expect(preview).toHaveAttribute('src', /^data:image\/png/);
  const plain = (await preview.getAttribute('src'))!;
  await pickCategory(page, 'Phụ kiện');
  await page.getByRole('checkbox', { name: 'Kính tròn' }).check();
  await expect(preview).not.toHaveAttribute('src', plain);
  await pickCategory(page, 'Nền');
  await pickOption(page, 'Kem ấm');
  const draft = await preview.getAttribute('src');
  await context.setOffline(true);
  await expect(save).toBeDisabled();
  await context.setOffline(false);
  await expect(save).toBeEnabled();
  const endpoint = '**/v1/me/avatar';
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') return route.fulfill({ status: 503, body: '{}' });
    return route.continue();
  });
  await save.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Chưa lưu được nhân vật' })).toBeVisible();
  await expect(preview).toHaveAttribute('src', draft!);
  await page.unroute(endpoint);
  await page.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(page).toHaveURL(/\/ho-so$/);
  await expect(savedImage).toBeVisible();
  expect(await photoBytes()).toBe(oldHash);

  await open();
  await pickCategory(page, 'Nền');
  await pickOption(page, 'Kem ấm');
  const put = response('PUT');
  await save.click();
  const res = await put;
  expect(res.status()).toBe(204);
  const jpeg = Buffer.from(res.request().postDataJSON().image, 'base64');
  expect(jpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  expect(jpeg.length).toBeLessThanOrEqual(36 * 1024);
  await expect(avatar.getByRole('status')).toHaveText('Đã lưu thay đổi ảnh đại diện.');
  await expect(savedImage).toBeVisible();
  expect(await photoBytes()).not.toBe(oldHash);
  await page.reload();
  await expect(savedImage).toBeVisible();
  const firstChibi = await photoBytes();
  await open();
  await pickOption(page, 'Nữ');
  await pickCategory(page, 'Tóc');
  await pickOption(page, 'Hai bím tóc');
  await pickCategory(page, 'Khuôn mặt');
  await pickOption(page, 'Cười híp mắt');
  await pickCategory(page, 'Trang phục');
  await pickOption(page, 'Áo cổ sen');
  await pickCategory(page, 'Phụ kiện');
  await pickOption(page, 'Hoa nhỏ');
  await page.getByRole('checkbox', { name: 'Khăn rằn' }).check();
  await page.getByRole('checkbox', { name: 'Kính tròn' }).check();
  await expect(preview).toHaveAttribute('src', /^data:image\/png/);
  const secondPut = response('PUT');
  await save.click();
  expect((await secondPut).status()).toBe(204);
  await expect(savedImage).toBeVisible();
  expect(await photoBytes()).not.toBe(firstChibi);
  await page.reload();
  await expect(savedImage).toBeVisible();
  expect(await savedImage.evaluate(async (el: HTMLImageElement) => { await el.decode(); return [el.naturalWidth, el.naturalHeight]; })).toEqual([256, 256]);
  const deleted = response('DELETE');
  await editProfile.click();
  await avatar.getByRole('button', { name: 'Xóa ảnh' }).click();
  expect((await deleted).status()).toBe(204);
  await expect(savedImage).toHaveCount(0);
});

test('Nam/Nữ chỉ đặt mẫu; nón, khăn, kính thay độc lập trên cùng kiểu tóc', async ({ page }) => {
  await page.goto('/ho-so');
  await page.getByText('Sửa hồ sơ', { exact: true }).click();
  await page.getByRole('link', { name: 'Tạo nhân vật' }).click();
  const preview = page.getByRole('img', { name: 'Xem trước nhân vật' });
  await expect(preview).toHaveAttribute('src', /^data:image\/png/);
  const boy = (await preview.getAttribute('src'))!;
  await pickOption(page, 'Nữ');
  await pickCategory(page, 'Tóc');
  await expect(page.getByRole('radio', { name: 'Tóc dài' })).toBeChecked();
  await pickOption(page, 'Tóc buộc cao');
  await pickCategory(page, 'Phụ kiện');
  const hat = page.getByRole('checkbox', { name: 'Nón lá' });
  const scarf = page.getByRole('checkbox', { name: 'Khăn rằn' });
  const glasses = page.getByRole('checkbox', { name: 'Kính tròn' });
  // Hàng trên có ba hình vật phẩm; hàng dưới có nơ, hoa và ô “không thêm”.
  const thumbnails = page.locator('.chibi-avatar-controls .chibi-avatar-item img');
  await expect(thumbnails).toHaveCount(5);
  await expect.poll(() => thumbnails.evaluateAll((imgs) => imgs.every((img) =>
    img instanceof HTMLImageElement && img.complete && img.naturalWidth >= 64 &&
    img.naturalHeight >= 64 && img.getBoundingClientRect().height >= 40
  ))).toBe(true);
  expect(await thumbnails.evaluateAll((imgs) => new Set(imgs.map((i) => i.getAttribute('src'))).size)).toBe(5);
  await expect(hat).not.toBeChecked();
  await expect(scarf).not.toBeChecked();
  await expect(glasses).not.toBeChecked();
  await expect(preview).toHaveAttribute('src', /^data:image\/png/);
  const picture = async () => (await preview.getAttribute('src'))!;
  const snapshot = await picture();
  await glasses.check();
  await expect(preview).not.toHaveAttribute('src', snapshot);
  const withGlasses = await picture();
  await hat.check();
  await expect(preview).not.toHaveAttribute('src', withGlasses);
  const withHat = await picture();
  await scarf.check();
  await expect(preview).not.toHaveAttribute('src', withHat);
  await expect(hat).toBeChecked();
  await expect(glasses).toBeChecked();
  await scarf.uncheck();
  await expect(preview).toHaveAttribute('src', withHat);
  await hat.uncheck();
  await expect(preview).toHaveAttribute('src', withGlasses);
  await glasses.uncheck();
  await expect(preview).toHaveAttribute('src', snapshot);

  await pickCategory(page, 'Mẫu');
  await pickOption(page, 'Nam');
  await expect(preview).toHaveAttribute('src', boy);
  await pickCategory(page, 'Tóc');
  await pickOption(page, 'Hai bím tóc');
  await pickCategory(page, 'Phụ kiện');
  await expect(hat).toBeChecked();
  await expect(scarf).toBeChecked();
  await expect(glasses).not.toBeChecked();
  await glasses.check();
  await expect(hat).toBeChecked();
  await expect(scarf).toBeChecked();
});

test('Bạn bè thấy đúng ảnh mình đã lưu ở Hồ sơ, không yêu cầu phối lại và không giữ ảnh khi mất mạng', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const username = 'chibi.' + randomBytes(5).toString('hex');
  const { accessToken } = await socialRequest<{ accessToken: string }>('/v1/auth/register', 'POST', undefined, { username, password: 'mat-khau-e2e-9x' });
  await socialRequest('/v1/friends/profile', 'PUT', accessToken, { displayName: 'An Tít' });
  await signInSocialLearner(page, username);
  await page.getByText('Sửa hồ sơ', { exact: true }).click();
  await page.getByRole('link', { name: 'Tạo nhân vật' }).click();
  await pickCategory(page, 'Phụ kiện');
  await page.getByRole('checkbox', { name: 'Kính tròn' }).check();
  await page.getByRole('button', { name: 'Lưu làm ảnh đại diện' }).click();
  const profilePhoto = page.locator('img[data-profile-photo="true"]');
  await expect(profilePhoto).toBeVisible();
  const hash = async (photo: typeof profilePhoto) => photo.evaluate(async img => {
    const bytes = await (await fetch((img as HTMLImageElement).src)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))];
  });
  const saved = await hash(profilePhoto);
  const mai = await socialLearner(browser, baseURL, 'Mai');
  try {
    const { code } = await socialRequest<{ code: string }>('/v1/friends/invite', 'POST', accessToken);
    await socialRequest('/v1/friends/accept', 'POST', mai.accessToken, { code });
    const writes: string[] = [];
    mai.page.on('request', r => {
      const path = new URL(r.url()).pathname;
      if (/^\/v1\/(me\/avatar|chat\/conversations|friends)(\/|$)/.test(path) && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(r.method())) writes.push(path);
    });
    await mai.page.locator('.tabbar a[href="/ban-be"]').click();
    const row = mai.page.getByRole('region', { name: 'Bạn và An Tít' });
    const portrait = row.locator('img');
    await expect(portrait).toBeVisible();
    expect(await hash(portrait)).toEqual(saved);
    await mai.context.setOffline(true);
    await expect(portrait).toHaveCount(0);
    await expect(row.locator('.avatar')).toHaveText('A');
    await mai.context.setOffline(false);
    await expect(portrait).toBeVisible();
    expect(await hash(portrait)).toEqual(saved);
    expect(writes).toEqual([]);
  } finally {
    await mai.context.close();
  }
});
