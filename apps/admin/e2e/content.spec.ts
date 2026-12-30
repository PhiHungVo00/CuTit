import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test, type Page, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { ContentEntry, ReleaseHistory, ReleasePreview } from '@vietlearning/contracts/api';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';

const at = '2026-12-12T00:00:00.000Z';
function hashEntry(id: string, rev: number, status: string, doc: object): string {
  return createHash('sha256').update(JSON.stringify({ id, rev, status, doc })).digest('hex');
}
function entry(id: string, kind: ContentEntry['kind'], label: string, doc: object, status: ContentEntry['status'] = 'draft') {
  const fullDoc = { id, ...doc };
  return {
    id, kind, label, rev: 2, status, hash: hashEntry(id, 2, status, fullDoc), doc: fullDoc, editedAt: at,
    origin: 'manual', editedByShort: 'editor01', reviewedAt: status === 'approved' ? at : null,
    reviewedByShort: status === 'approved' ? 'editor01' : null,
    rejectReason: null, deprecated: false, hasApproved: status === 'approved',
  };
}

async function mockContent(page: Page, releases?: { preview: ReleasePreview; history: ReleaseHistory['items'] }) {
  const lesson = {
    id: 'u801-l1', title: 'Chọn rau củ ở chợ', titleEn: 'Picking vegetables',
    exercises: [{ type: 'meaning', word: 'w801', dir: 'en-vi' }, { type: 'listen', word: 'w802' }],
  };
  const data = [
    entry('vi-a1', 'course', 'Tiếng Việt A1', { unitIds: ['u801', 'u802'] }, 'approved'),
    entry('u801', 'unit', 'Đi chợ cùng Cu Tít', {
      title: 'Đi chợ cùng Cu Tít', titleEn: 'At the market', level: 'A1', icon: '🧺', reviewed: false,
      lessons: [lesson, { ...lesson, id: 'u801-l2', title: 'Hỏi giá', titleEn: 'Asking the price' }], testOut: [],
    }),
    entry('u802', 'unit', 'Bữa cơm gia đình', {
      title: 'Bữa cơm gia đình', titleEn: 'Family dinner', level: 'A1', icon: '🍚', reviewed: true, lessons: [], testOut: [],
    }, 'approved'),
    entry('w801', 'word', 'cà tím', { vi: 'cà tím', en: 'eggplant', note: 'Một loại rau củ thường bán ở chợ.', reviewed: false }),
    entry('w802', 'word', 'cà rốt', { vi: 'cà rốt', en: 'carrot', reviewed: true }, 'approved'),
    entry('w803', 'word', 'bí đỏ', { vi: 'bí đỏ', en: 'pumpkin', reviewed: false }, 'in_review'),
    entry('m801', 'media', 'Giỏ rau củ', { kind: 'image', source: 'fluent', license: 'MIT', credit: 'Microsoft', altVi: 'Giỏ rau củ', altEn: 'Vegetable basket', reviewed: true }, 'approved'),
  ];
  type AudioRow = { id: string; text: string; dialect: string; key: string; status: string; origin: string; createdAt: string; needsHuman: boolean; canReview: boolean; rejectReason: string | null };
  const audioEntries: AudioRow[] = [
    { id: '11111111-1111-4111-8111-111111111111', text: 'cà tím', dialect: 'north', key: 'a'.repeat(64), status: 'in_review', origin: 'upload', createdAt: at, needsHuman: true, canReview: true, rejectReason: null },
    { id: '22222222-2222-4222-8222-222222222222', text: 'cà tím', dialect: 'north', key: 'b'.repeat(64), status: 'approved', origin: 'record', createdAt: at, needsHuman: false, canReview: false, rejectReason: null },
    { id: '33333333-3333-4333-8333-333333333333', text: 'cà rốt', dialect: 'north', key: 'c'.repeat(64), status: 'approved', origin: 'seed', createdAt: at, needsHuman: false, canReview: false, rejectReason: null },
  ];
  const calls: Array<{ id: string; body: { baseRev: number; baseHash: string; doc: Record<string, unknown> } }> = [];
  const audioPreviews: Array<{ key: string; auth: string | null }> = [];
  const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  await page.route(`http://localhost:${GATEWAY_PORT}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      'access-control-allow-origin': `http://localhost:${ADMIN_PORT}`,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, PUT, POST, OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const send = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (url.pathname.endsWith('/auth/refresh')) return send({ accessToken: 'fixture-admin', expiresIn: 600 });
    if (url.pathname.endsWith('/session')) return send({ userIdShort: 'editor01', roles: [releases ? 'owner' : 'editor'] });
    if (url.pathname.endsWith('/content/audio/synthesize')) {
      const body = request.postDataJSON() as { text: string; dialect: string };
      const created: AudioRow = { id: '44444444-4444-4444-8444-444444444444', text: body.text, dialect: body.dialect, key: 'e'.repeat(64), status: 'in_review', origin: 'worker', createdAt: at, needsHuman: false, canReview: false, rejectReason: null };
      audioEntries.push(created);
      return send(created, 201);
    }
    if (url.pathname.endsWith('/queue')) return send({ items: [], nextCursor: null, pendingCount: 0 });
    if (url.pathname.includes('/media/fluent/')) {
      const name = decodeURIComponent(url.pathname.split('/').at(-1)!).replace(/\.svg$/, '');
      const images: Record<string, string> = { Cow: 'cow', Cat: 'cat', Dog: 'dog', Carrot: 'carrot' };
      if (!Object.prototype.hasOwnProperty.call(images, name)) return send({ error: 'not_found' }, 404);
      return route.fulfill({
        status: 200, headers: { ...headers, 'content-type': 'image/svg+xml' },
        path: resolve('../gateway/data/fluent', name, 'Flat', `${images[name]}_flat.svg`),
      });
    }
    if (url.pathname.endsWith('/content/fluent')) {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const names = ['Cow', 'Cat', 'Dog', 'Carrot'].filter((name) => name.toLowerCase().includes(q));
      return send({ items: names.map((fluentName) => ({ fluentName })) });
    }
    if (url.pathname.endsWith('/content/media/fluent') || url.pathname.endsWith('/content/media/upload')) {
      const isUpload = url.pathname.endsWith('/upload');
      const altVi = isUpload ? 'Cu Tít chào' : 'Con bò';
      const created = entry(isUpload ? 'm903' : 'm902', 'media', altVi, {
        kind: 'image', ...(isUpload ? {} : { source: 'fluent', license: 'MIT', credit: 'Microsoft Fluent Emoji' }),
        altVi, altEn: isUpload ? 'Cu Tít saying hello' : 'A cow',
        file: `${'a'.repeat(64)}.${isUpload ? 'webp' : 'svg'}`, reviewed: true,
      }, 'approved');
      data.push(created);
      return send({ current: created, approved: created, revisions: [created] });
    }
    const mediaPreviewMatch = url.pathname.match(/\/content\/media\/([a-f0-9]{64}\.(svg|webp))$/);
    if (mediaPreviewMatch && request.method() === 'GET') {
      if (!request.headers().authorization) return send({ error: 'unauthorized' }, 401);
      const isSvg = mediaPreviewMatch[2] === 'svg';
      return route.fulfill({
        status: 200,
        headers: { ...headers, 'content-type': isSvg ? 'image/svg+xml' : 'image/webp' },
        path: isSvg
          ? resolve('../gateway/data/fluent/Cow/Flat/cow_flat.svg')
          : resolve('../../packages/ui/assets/cutit/cutit-chao.webp'),
      });
    }
    const audioPreviewMatch = url.pathname.match(/\/content\/audio\/([a-f0-9]{64})\.wav$/);
    if (audioPreviewMatch && request.method() === 'GET') {
      const auth = request.headers().authorization ?? null;
      if (!auth) return send({ error: 'unauthorized' }, 401);
      audioPreviews.push({ key: audioPreviewMatch[1]!, auth });
      if (!audioEntries.some((row) => row.key === audioPreviewMatch[1])) return send({ error: 'not_found' }, 404);
      return route.fulfill({
        status: 200,
        headers: { ...headers, 'content-type': 'audio/wav' },
        body: wavBytes(),
      });
    }
    if (releases && url.pathname.endsWith('/content/release/preview')) return send(releases.preview);
    if (releases && url.pathname.endsWith('/content/releases')) return send({ items: releases.history });
    if (releases && url.pathname.endsWith('/content/releases/3/rollback')) {
      releases.history.unshift({ version: 5, publishedAt: at, publishedByShort: 'owner001', rolledBackFrom: 3 });
      return send({ version: 5 });
    }
    if (url.pathname.endsWith('/content/audio') && request.method() === 'GET') {
      const text = url.searchParams.get('text') ?? '';
      const items = audioEntries.filter((row) => row.text === text && row.dialect === url.searchParams.get('dialect'));
      return send({ items });
    }
    if (url.pathname.endsWith('/content/audio') && request.method() === 'POST') {
      const created = { id: '55555555-5555-4555-8555-555555555555', text: 'cà tím', dialect: 'north', key: 'd'.repeat(64), status: 'in_review', origin: 'upload', createdAt: at, needsHuman: false, canReview: true, rejectReason: null };
      audioEntries.push(created);
      return send(created, 201);
    }
    const audioMatch = url.pathname.match(/\/content\/audio\/([0-9a-f-]+)\/(approve|reject)$/);
    if (audioMatch) {
      const row = audioEntries.find((entry) => entry.id === audioMatch[1]);
      if (!row) return send({ error: 'not_found' }, 404);
      row.status = audioMatch[2] === 'approve' ? 'approved' : 'rejected';
      row.canReview = false;
      if (audioMatch[2] === 'reject') row.rejectReason = (request.postDataJSON() as { reason: string }).reason;
      return send(row);
    }
    if (url.pathname.endsWith('/content/items')) {
      const q = url.searchParams;
      const items = data.filter((item) =>
        (!q.has('kind') || item.kind === q.get('kind')) &&
        (!q.has('status') || item.status === q.get('status')) &&
        (!q.has('origin') || item.origin === q.get('origin')) &&
        fold(item.label + ' ' + item.id).includes(fold(q.get('q') ?? '')));
      return send({ items, total: items.length });
    }
    const id = url.pathname.split('/').at(-1);
    const item = data.find((entry) => entry.id === id);
    if (!item) return send({ error: 'not_found' }, 404);
    const approved = item.status === 'approved' ? { ...item } : null;
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as typeof calls[number]['body'];
      calls.push({ id: item.id, body });
      if (body.baseRev !== item.rev || body.baseHash !== item.hash) {
        return send({ error: 'stale', currentRev: item.rev, currentHash: item.hash }, 409);
      }
      const nextRev = item.rev + 1;
      Object.assign(item, { doc: body.doc, rev: nextRev, status: 'draft', hash: hashEntry(item.id, nextRev, 'draft', body.doc) });
    }
    return send({ current: item, approved, revisions: [item] });
  });
  return { calls, audioPreviews };
}

test('kho nội dung: từ thẻ đến chi tiết và về đúng thẻ trên màn hẹp; không đổi tiêu điểm desktop', async ({ page }) => {
  const { calls: writes } = await mockContent(page);
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Kho nội dung', exact: true }).click();
  const item = page.getByRole('button', { name: /cà tím.*w801/ });
  const detail = page.getByRole('region', { name: 'Chi tiết nội dung' });
  const back = page.getByRole('button', { name: 'Về danh sách nội dung' });
  const field = page.getByLabel('Tiếng Việt', { exact: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 390, 850]) {
    await page.setViewportSize({ width, height: 640 });
    await item.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await item.click();
    await expect(detail).toBeFocused();
    await expect(back).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport();
    await field.fill('cà tím đang sửa');
    await back.click();
    await expect(item).toBeFocused();
    await expect(item).toBeInViewport({ ratio: 0.999 }); // lệch dưới 1px khi menu thêm mục
    expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Enter');
    await expect(detail).toBeFocused();
    await expect(field).toHaveValue('cà tím đang sửa');
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(item).toBeFocused();
  }

  for (const width of [851, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await item.click();
    await expect(item).toBeFocused();
    await expect(back).toBeHidden();
    await expect(field).toHaveValue('cà tím đang sửa');
  }
  expect(writes).toEqual([]);
});

test('kho nội dung: giữ tìm kiếm và bộ lọc khi trở về, có đích an toàn nếu thẻ đã khuất', async ({ page }) => {
  await mockContent(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Kho nội dung', exact: true }).click();
  const kind = page.getByRole('combobox', { name: 'Loại nội dung', exact: true });
  const search = page.getByLabel('Tìm nội dung');
  const item = page.getByRole('button', { name: /cà tím.*w801/ });
  const back = page.getByRole('button', { name: 'Về danh sách nội dung' });
  await kind.selectOption('word');
  await search.fill('ca tim');
  await item.click();
  await expect(back).toBeInViewport({ ratio: 1 });
  await back.click();
  await expect(item).toBeFocused();
  await expect(search).toHaveValue('ca tim');
  await expect(kind).toHaveValue('word');
  await search.fill('bi do');
  await expect(page.getByRole('button', { name: /bí đỏ.*w803/ })).toBeVisible();
  await expect(item).toHaveCount(0);
  await back.click();
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect(search).toHaveValue('bi do');
});

test('chuyển mục và xem trước: các nút không trượt khi xuất hiện, giảm chuyển động tắt hiệu ứng', async ({ page }) => {
  await mockContent(page);
  // Tua chính hoạt ảnh của khung, tránh phụ thuộc tốc độ máy chạy và thời gian tải dữ liệu.
  async function checkFrame(button: Locator, reduce: boolean) {
    const result = await button.evaluate((target) => {
      const animations = target.closest('.ops-panel, .ops-case-inner')!.getAnimations();
      const positions = [0, 0.5, 1].map((fraction) => {
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) * fraction;
        }
        const { x, y } = target.getBoundingClientRect();
        return [x, y];
      });
      return { count: animations.length, positions };
    });
    if (reduce) expect(result.count).toBe(0);
    else expect(result.count).toBeGreaterThan(0);
    expect(result.positions[0]).toEqual(result.positions[2]);
    expect(result.positions[1]).toEqual(result.positions[2]);
  }

  for (const reduce of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
    await page.goto(`http://localhost:${ADMIN_PORT}/`);
    await page.getByRole('button', { name: 'Chủ đề & bài học', exact: true }).click();
    const unit = page.getByRole('button', { name: /Đi chợ cùng Cu Tít.*u801/ });
    await expect(unit).toBeVisible();
    await checkFrame(unit, reduce);
    await unit.click();
    const preview = page.getByRole('button', { name: 'Xem trước', exact: true });
    await preview.click();
    const close = page.getByRole('button', { name: 'Đóng xem trước' });
    await expect(close).toBeFocused();
    await checkFrame(close, reduce);
    if (reduce) await page.keyboard.press('Escape');
    else await close.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(preview).toBeFocused();
  }
});

test('soạn từ, xếp unit và bài, xem trước nội dung nháp', async ({ page }) => {
  page.setDefaultTimeout(10_000);
  const { calls } = await mockContent(page);
  const shots = process.env.E2E_CONTENT_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const screenshot = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), animations: 'disabled', scale: 'css' });
  };
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Kho nội dung', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Phát hành nội dung', exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Loại nội dung', exact: true }).selectOption('word');
  await page.getByLabel('Tìm nội dung').fill('ca tim');
  await page.getByRole('button', { name: /cà tím.*w801/ }).click();
  await expect(page.getByLabel('Tiếng Việt', { exact: true })).toHaveValue('cà tím');
  await screenshot('01-noi-dung.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel('Tiếng Việt', { exact: true }).fill('cà tím Nhật');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản chỉnh sửa.' })).toBeVisible();
  expect(calls[0]).toMatchObject({ id: 'w801', body: { baseRev: 2, baseHash: expect.stringMatching(/^[a-f0-9]{64}$/), doc: { vi: 'cà tím Nhật' } } });

  await page.getByRole('button', { name: 'Chủ đề & bài học', exact: true }).click();
  await page.getByRole('button', { name: /Đi chợ cùng Cu Tít.*u801/ }).click();
  await expect(page.getByRole('button', { name: 'Xem trước', exact: true })).toBeEnabled();
  await screenshot('02-unit-va-bai.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Đưa Bữa cơm gia đình lên' }).click();
  await page.getByRole('button', { name: 'Lưu thứ tự chủ đề' }).click();
  await expect.poll(() => calls[1]).toMatchObject({ id: 'vi-a1', body: { baseRev: 2, baseHash: expect.stringMatching(/^[a-f0-9]{64}$/), doc: { unitIds: ['u802', 'u801'] } } });

  await page.getByRole('button', { name: 'Đưa Hỏi giá lên' }).click();
  await page.getByRole('button', { name: 'Đưa 2. Nghe chọn từ lên' }).click();
  await page.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('meaning');
  await page.getByLabel('Tìm từ', { exact: true }).fill('bi do');
  await page.getByRole('button', { name: /bí đỏ.*w803/ }).click();
  await page.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect.poll(() => calls[2]).toMatchObject({ id: 'u801', body: { baseRev: 2, baseHash: expect.stringMatching(/^[a-f0-9]{64}$/), doc: { lessons: [
    { id: 'u801-l2' }, { id: 'u801-l1', exercises: [{ type: 'listen' }, { type: 'meaning', word: 'w801' }, { type: 'meaning', word: 'w803' }] },
  ] } } });

  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  const preview = page.getByRole('dialog', { name: /Xem trước/ });
  await expect(preview.getByRole('button', { name: 'cà rốt', exact: true })).toBeVisible();
  await preview.getByRole('button', { name: 'Bài tập sau' }).click();
  await expect(preview.getByRole('button', { name: 'cà tím Nhật', exact: true })).toBeVisible();
  await screenshot('03-xem-truoc.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await preview.getByRole('button', { name: 'Đóng xem trước' }).click();
  await expect(preview).toHaveCount(0);
});

test('thêm tranh: chọn từ thư viện Fluent và tải ảnh lên', async ({ page }) => {
  page.setDefaultTimeout(10_000);
  await mockContent(page);
  const shots = process.env.E2E_MEDIA_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const screenshot = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), animations: 'disabled', scale: 'css' });
  };
  await page.setViewportSize({ width: 1120, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Kho nội dung', exact: true }).click();
  await page.getByLabel('Soạn mục mới').selectOption('media');
  await expect(page.getByRole('heading', { name: 'Thêm tranh mới' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Tìm tranh Fluent' }).fill('cow');
  await page.getByRole('button', { name: 'Cow', exact: true }).click();
  await expect(page.getByText('Đã chọn: Cow')).toBeVisible();
  await page.getByLabel('Mô tả ảnh tiếng Việt').fill('Con bò');
  await page.getByLabel('Mô tả ảnh tiếng Anh').fill('A cow');
  await expect(page.getByLabel(/Giấy phép|Nguồn hoặc tác giả/)).toHaveCount(0);
  await expect.poll(() => page.getByRole('button', { name: 'Cow', exact: true }).locator('img').evaluate(
    (img: HTMLImageElement) => img.naturalWidth,
  )).toBeGreaterThan(0);
  await screenshot('01-thu-vien-fluent.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Lưu tranh' }).click();
  await expect(page.getByLabel('Mô tả ảnh tiếng Việt')).toHaveValue('Con bò');
  const editor = page.locator('.content-editor');
  await expect(editor.getByText('Đã duyệt', { exact: true })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Gửi duyệt' })).toHaveCount(0);
  await expect(editor.getByLabel(/Nguồn tranh|Giấy phép|Ghi công/)).toHaveCount(0);

  await page.getByLabel('Soạn mục mới').selectOption('media');
  await page.getByRole('button', { name: 'Tải lên' }).click();
  await page.getByLabel('Mô tả ảnh tiếng Việt').fill('Cu Tít chào');
  await page.getByLabel('Mô tả ảnh tiếng Anh').fill('Cu Tít saying hello');
  await expect(page.getByLabel(/Giấy phép|Nguồn hoặc tác giả/)).toHaveCount(0);
  await page.getByLabel('Tệp ảnh').setInputFiles(resolve('../../packages/ui/assets/cutit/cutit-chao.webp'));
  await expect.poll(() => page.getByRole('img', { name: 'Xem trước ảnh đã chọn' }).evaluate(
    (img: HTMLImageElement) => img.naturalWidth,
  )).toBeGreaterThan(0);
  await screenshot('02-tai-anh-len.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Lưu tranh' }).click();
  await expect(page.getByLabel('Mô tả ảnh tiếng Việt')).toHaveValue('Cu Tít chào');
  await expect(editor.getByText('Đã duyệt', { exact: true })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Gửi duyệt' })).toHaveCount(0);
});

test('trang phát hành: kiểm trợ năng, quay lại và mở mục có lỗi', async ({ page }) => {
  const releases = {
    preview: {
      changedUnits: [{ id: 'u801', label: 'Đi chợ cùng Cu Tít' }],
      added: [{ id: 'w802', label: 'cà rốt' }, { id: 'w803', label: 'bí đỏ' }],
      deprecated: [{ id: 'w804', label: 'rau cải' }],
      excluded: [{ unitId: 'u801', lessonId: 'u801-l2', label: 'Hỏi giá', reason: 'unapproved_ref' }],
      errors: [], sharedChanged: false,
    },
    history: [
      { version: 4, publishedAt: at, publishedByShort: 'owner001', rolledBackFrom: null },
      { version: 3, publishedAt: '2026-12-10T03:00:00.000Z', publishedByShort: 'duyet001', rolledBackFrom: null },
      { version: 2, publishedAt: '2026-12-08T03:00:00.000Z', publishedByShort: 'duyet001', rolledBackFrom: null },
    ],
  } satisfies { preview: ReleasePreview; history: ReleaseHistory['items'] };
  const shots = process.env.E2E_RELEASE_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const screenshot = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), animations: 'disabled', fullPage: true, scale: 'css' });
  };
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockContent(page, releases);
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  const openRelease = () => page.getByRole('button', { name: 'Phát hành nội dung', exact: true }).click();
  await openRelease();
  await expect(page.getByRole('button', { name: 'Phát hành ngay' })).toBeEnabled();
  await expect(page.getByText('Đang dùng', { exact: true })).toBeVisible();
  await screenshot('01-xem-truoc-va-lich-su.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const rollback = page.getByRole('button', { name: 'Quay lại bản 3' });
  await rollback.click();
  const dialog = page.getByRole('dialog', { name: 'Quay lại bản 3?' });
  await expect(dialog).toBeVisible();
  await page.mouse.click(3, 3); // nền ngoài hộp thoại chỉ hủy, không xác nhận
  await expect(dialog).toBeHidden();
  await expect(rollback).toBeFocused();
  expect(releases.history[0].version).toBe(4);
  await rollback.click();
  await expect(dialog).toBeVisible();
  await screenshot('02-xac-nhan-quay-lai.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Xác nhận quay lại' }).click();
  await expect(page.getByText('Đã phát hành bản 5 từ bản 3.')).toBeVisible();
  await expect(page.getByText('Phát hành lại từ bản 3')).toBeVisible();

  const preview: ReleasePreview = releases.preview;
  preview.errors.push({ from: 'w801', to: 'm99', reason: 'broken_ref', itemId: 'w801', label: 'cà tím' });
  await page.getByRole('button', { name: 'Kho nội dung', exact: true }).click();
  await openRelease();
  await expect(page.getByRole('heading', { name: 'Cần sửa trước khi phát hành' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Phát hành ngay' })).toBeDisabled();
  await screenshot('03-can-sua-truoc-khi-phat-hanh.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Mở mục cà tím' }).click();
  await expect(page.getByLabel('Tiếng Việt', { exact: true })).toHaveValue('cà tím');
});

function wavBytes(): Buffer {
  const samples = 11_520; // 0,48 s, như mẫu Nhập môn.
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(buf.length - 8, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(24_000, 24); buf.writeUInt32LE(48_000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40);
  buf.writeInt16LE(-12_345, 44); buf.writeInt16LE(23_456, buf.length - 2);
  return buf;
}

test('âm thanh: trạng thái rỗng, nghe bản chờ duyệt rồi duyệt và tải tệp lên', async ({ page }) => {
  const releases = {
    preview: { changedUnits: [], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false },
    history: [],
  } satisfies { preview: ReleasePreview; history: ReleaseHistory['items'] };
  const shots = process.env.E2E_AUDIO_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const screenshot = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  };
  page.setDefaultTimeout(10_000);
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { audioPreviews } = await mockContent(page, releases);
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Kho nội dung', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại nội dung', exact: true }).selectOption('word');
  await page.getByLabel('Tìm nội dung').fill('bi do');
  await page.getByRole('button', { name: /bí đỏ.*w803/ }).click();
  await expect(page.getByText('Chưa có bản ghi cho chữ này.')).toBeVisible();
  await screenshot('01-chua-co-ban-ghi.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByLabel('Tìm nội dung').fill('ca tim');
  await page.getByRole('button', { name: /cà tím.*w801/ }).click();
  await expect(page.locator('audio')).toHaveCount(2);
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => audioPreviews).toContainEqual({ key: 'a'.repeat(64), auth: 'Bearer fixture-admin' });
  await expect(page.locator('fieldset.audio-panel .badge', { hasText: 'Chờ duyệt' })).toBeVisible();
  await screenshot('02-ban-ghi-cho-duyet.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(page.getByText('Đã lưu.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(2);

  const source = wavBytes();
  const upload = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/content/audio'));
  await page.getByLabel('Tải tệp âm thanh lên').setInputFiles({ name: 'ca-tim.wav', mimeType: 'audio/wav', buffer: source });
  const request = await upload;
  const form = await new Response(new Uint8Array(request.postDataBuffer()!), {
    headers: { 'content-type': request.headers()['content-type']! },
  }).formData();
  const wav = form.get('file');
  expect(wav).toBeInstanceOf(Blob);
  expect(Buffer.from(await (wav as Blob).arrayBuffer()).equals(source)).toBe(true);
  await expect(page.getByText('Đã gửi bản ghi mới. Hãy nhờ người khác nghe và duyệt.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(3);

  await page.getByRole('button', { name: 'Tạo âm thanh', exact: true }).click();
  await expect(page.getByText('Đã tạo âm thanh. Hãy nghe thử; bản này cần người khác duyệt trước khi phát hành.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(4);
  await expect(page.locator('fieldset.audio-panel').getByText('Tạo tự động')).toBeVisible();
  await screenshot('03-da-tai-va-tao-am-thanh.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});


test('nhập bằng AI: dán văn bản, xem đề xuất và báo khi máy chủ tắt AI', async ({ page }) => {
  const shots = process.env.E2E_AI_IMPORT_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const capture = async (name: string) => {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  };
  page.setDefaultTimeout(10_000);
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockContent(page);
  const jobId = '77777777-7777-4777-8777-777777777777';
  const uploads: string[] = [];
  const headers = {
    'access-control-allow-origin': `http://localhost:${ADMIN_PORT}`,
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, PUT, POST, OPTIONS',
  };
  await page.route(`http://localhost:${GATEWAY_PORT}/admin/v1/content/import**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/content/import') && request.method() === 'POST') {
      const body = request.postDataBuffer()?.toString('utf8') ?? '';
      uploads.push(body);
      if (body.includes('filename="bai-hoc.pdf"')) return route.fulfill({ status: 503, json: { error: 'ai_import_disabled' }, headers });
      return route.fulfill({ status: 202, json: { jobId }, headers });
    }
    if (url.pathname.endsWith(`/content/import/${jobId}`)) return route.fulfill({ json: {
      status: 'ready',
      result: {
        added: [
          { row: 1, id: 'new:1', kind: 'word', doc: { vi: 'xin chào', en: 'hello' } },
          { row: 2, id: 'new:2', kind: 'sentence', doc: { level: 1, topic: 'greeting', translation: 'My name is Lan.', tokens: [{ text: 'Tôi', tag: 'pronoun' }, { text: 'tên là', tag: 'verb' }, { text: 'Lan.', tag: 'noun' }], accepted: [[0, 1, 2]] } },
        ],
        changed: [{ row: 3, id: 'u801', kind: 'unit', before: { title: 'Đi chợ cùng Cu Tít', lessons: [] }, after: { title: 'Đi chợ cùng Cu Tít', lessons: [{ id: 'u801l3', title: 'Chào hỏi', exercises: [] }] } }],
        unchanged: [],
        errors: [],
      },
    }, headers });
    return route.fallback();
  });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Nhập/xuất học liệu', exact: true }).click();
  await expect(page.getByText('Chưa có nội dung xem trước')).toBeVisible();
  await page.getByLabel('Hoặc dán văn bản').fill('Bài 3: Chào hỏi. Xin chào! Tôi tên là Lan.');
  await capture('01-dan-van-ban.png');

  await page.getByRole('button', { name: 'Xem trước văn bản dán', exact: true }).click();
  const table = page.getByRole('table', { name: 'Kết quả xem trước' });
  await expect(table.getByText('OK · Mục mới', { exact: true })).toHaveCount(2);
  await expect(table.getByText('OK · Có thay đổi', { exact: true })).toBeVisible();
  expect(uploads[0]).toContain('filename="van-ban-dan.txt"');
  await capture('02-de-xuat-tu-ai.png');

  await page.getByLabel('Tệp nội dung').setInputFiles({ name: 'bai-hoc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  await expect(page.getByText('Máy chủ chưa bật nhập bằng AI. Bạn vẫn nhập được JSON, XLSX, CSV và ZIP.')).toBeVisible();
  await capture('03-may-chu-tat-ai.png');
});

test('menu chủ app: chữ nằm trong từng nút, đủ vùng chạm và Tab đúng thứ tự ở cả hai ngôn ngữ', async ({ page }) => {
  await mockContent(page, {
    preview: { changedUnits: [], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false },
    history: [],
  });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  const buttons = page.locator('#ops-nav button');
  await expect(buttons.first()).toBeVisible();
  const count = await buttons.count();
  const eventsOn = process.env.VITE_PRIVATE_EVENTS_ENABLED === 'true';
  expect(count).toBe(eventsOn ? 16 : 15);
  const groupLabels = page.locator('#ops-nav .ops-nav-group-label');
  const menuToggle = page.getByRole('button', { name: 'Menu', exact: true });
  const ensureMenuOpen = async () => {
    if (await menuToggle.isVisible() && (await menuToggle.getAttribute('aria-expanded')) === 'false') {
      await menuToggle.click();
    }
  };
  for (const lang of ['vi', 'en']) {
    if (lang === 'en') {
      await ensureMenuOpen();
      await page.getByRole('button', { name: 'English', exact: true }).click();
    }
    await expect(buttons.first()).toHaveAccessibleName(lang === 'vi' ? 'Kho nội dung' : 'Content library');
    await expect(groupLabels).toHaveText(lang === 'vi'
      ? ['Nội dung học', ...(eventsOn ? ['Sự kiện'] : []), 'Vận hành']
      : ['Learning content', ...(eventsOn ? ['Events'] : []), 'Operations']);
    for (const width of [320, 390, 520, 521, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await ensureMenuOpen();
      const bad = await buttons.evaluateAll(async (nodes) => {
        await document.fonts.ready;
        return nodes.filter((button) => {
          const box = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(button.querySelector('span')!);
          return box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth ||
            [...range.getClientRects()].some((r) => r.left < box.left - 1 || r.right > box.right + 1 ||
              r.top < box.top - 1 || r.bottom > box.bottom + 1);
        }).map((b) => b.textContent);
      });
      expect.soft(bad, `${lang} – ${width}px`).toEqual([]);
      await buttons.first().focus();
      for (let index = 1; index < count; index++) {
        await page.keyboard.press('Tab');
        await expect(buttons.nth(index)).toBeFocused();
      }
      await expect(page.locator('[data-admin-guide="nav-queue"]')).toHaveAttribute('aria-current', 'page');
    }
  }
});

test('Chờ duyệt vào Kho nội dung với bộ lọc thật, không ghi, không làm mất bản đang soạn', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await mockContent(page, {
    preview: { changedUnits: [], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false },
    history: [],
  });
  const writes: string[] = [];
  page.on('request', (request) => {
    if (/\/admin\/v1\/content\//.test(request.url()) && request.method() !== 'GET') writes.push(request.method());
  });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  const menuToggle = page.getByRole('button', { name: 'Menu', exact: true });
  await menuToggle.click();
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('button', { name: 'Góp ý bài học' })).toHaveAttribute('aria-current', 'page');
  const shortcut = nav.getByRole('button', { name: 'Chờ duyệt', exact: true });
  const status = page.getByRole('combobox', { name: 'Trạng thái', exact: true });
  const getsReview = () => page.waitForRequest((request) => {
    const url = new URL(request.url());
    return request.method() === 'GET' && url.pathname.endsWith('/content/items') &&
      url.searchParams.get('status') === 'in_review' && !url.searchParams.get('q') && !url.searchParams.get('kind');
  });
  await shortcut.focus();
  await Promise.all([getsReview(), page.keyboard.press('Enter')]);
  await expect(status).toBeFocused();
  await expect(status).toHaveValue('in_review');
  await expect(page.getByRole('button', { name: /bí đỏ.*w803/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /cà tím.*w801/ })).toHaveCount(0);

  await status.selectOption('');
  await page.getByRole('button', { name: /cà tím.*w801/ }).click();
  const draft = page.getByLabel('Tiếng Việt', { exact: true });
  await draft.fill('cà tím đang soạn');
  await page.getByRole('searchbox', { name: 'Tìm nội dung' }).fill('không trùng');
  await menuToggle.click();
  await expect(nav.getByRole('button', { name: 'Kho nội dung', exact: true })).toHaveAttribute('aria-current', 'page');
  await Promise.all([getsReview(), shortcut.click()]);
  await expect(status).toBeFocused();
  await expect(status).toHaveValue('in_review');
  await expect(page.getByRole('searchbox', { name: 'Tìm nội dung' })).toHaveValue('');
  await expect(draft).toHaveValue('cà tím đang soạn');
  expect(writes).toEqual([]);
});
