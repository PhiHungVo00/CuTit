import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signInSocialLearner, socialRequest } from './ban-be-helpers';

const solidPng = async (page: Page) => page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#97584c';
  g.fillRect(0, 0, 256, 256);
  return c.toDataURL('image/png').split(',')[1];
});

test('khách phối chibi và duyệt bàn phím, không gửi ảnh', async ({ page, context }) => {
  const writes: string[] = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/v1/me/avatar') writes.push(r.method()); });
  await page.goto('/ho-so');
  const create = page.getByRole('button', { name: 'Tạo nhân vật', exact: true });
  await create.click();
  const preview = page.getByRole('img', { name: 'Xem trước nhân vật' });
  await expect(preview).toBeVisible();
  const before = await preview.getAttribute('src');
  await page.getByRole('radio', { name: 'Mái rối' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Rẽ mái' })).toBeChecked();
  await expect(preview).not.toHaveAttribute('src', before!);
  await context.setOffline(true);
  await page.getByRole('radio', { name: 'Nháy mắt' }).check();
  await expect(page.getByRole('button', { name: 'Lưu làm ảnh đại diện' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(create).toBeFocused();
  expect(writes).toEqual([]);
});

test('tài khoản vẫn chọn/xóa ảnh; tạo chibi chỉ thay ảnh sau lưu, giữ bản thử nếu lỗi', async ({ page, context }) => {
  const username = 'chibi.' + randomBytes(5).toString('hex');
  await socialRequest('/v1/auth/register', 'POST', undefined, { username, password: 'mat-khau-e2e-9x' });
  await signInSocialLearner(page, username);
  const avatar = page.getByRole('region', { name: 'Ảnh đại diện' });
  const response = (method: string) => page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/me/avatar' && r.request().method() === method);
  const beforePut = response('PUT');
  await avatar.locator('input[type=file]').setInputFiles({ name: 'qa.png', mimeType: 'image/png', buffer: Buffer.from(await solidPng(page), 'base64') });
  expect((await beforePut).status()).toBe(204);
  const savedImage = avatar.locator('img[alt=""]');
  await expect(savedImage).toBeVisible();
  const oldSrc = await savedImage.getAttribute('src');
  await avatar.getByRole('button', { name: 'Tạo nhân vật' }).click();
  const preview = avatar.getByRole('img', { name: 'Xem trước nhân vật' });
  const save = avatar.getByRole('button', { name: 'Lưu làm ảnh đại diện' });
  await avatar.getByRole('radio', { name: 'Kính tròn' }).check();
  await avatar.getByRole('radio', { name: 'Đồng xanh' }).check();
  const draft = await preview.getAttribute('src');
  await expect(savedImage).toHaveAttribute('src', oldSrc!);
  await context.setOffline(true);
  await expect(save).toBeDisabled();
  await context.setOffline(false);
  await expect(save).toBeEnabled();
  // Thay duy nhất phản hồi lần gửi thất bại; Gateway thật cho các lần còn lại.
  const endpoint = '**/v1/me/avatar';
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') return route.fulfill({ status: 503, body: '{}' });
    return route.continue();
  });
  await save.click();
  await expect(avatar.getByRole('alert')).toBeVisible();
  await expect(preview).toHaveAttribute('src', draft!);
  await expect(savedImage).toHaveAttribute('src', oldSrc!);
  await page.unroute(endpoint);
  const put = response('PUT');
  await save.click();
  const res = await put;
  expect(res.status()).toBe(204);
  const jpeg = Buffer.from(res.request().postDataJSON().image, 'base64');
  expect(jpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  expect(jpeg.length).toBeLessThanOrEqual(36 * 1024);
  await expect(avatar.getByRole('status')).toHaveText('Đã lưu nhân vật làm ảnh đại diện.');
  await expect(preview).toHaveCount(0);
  await expect(savedImage).not.toHaveAttribute('src', oldSrc!);

  await page.reload();
  await expect(savedImage).toBeVisible();
  const shape = await savedImage.evaluate(async (el: HTMLImageElement) => { await el.decode(); return [el.naturalWidth, el.naturalHeight]; });
  expect(shape).toEqual([256, 256]);
  const deleted = response('DELETE');
  await avatar.getByRole('button', { name: 'Xóa ảnh' }).click();
  expect((await deleted).status()).toBe(204);
  await expect(savedImage).toHaveCount(0);
});
