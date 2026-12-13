import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { ContentEntry, ReleaseHistory, ReleasePreview } from '@vietlearning/contracts/api';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';

const at = '2026-12-12T00:00:00.000Z';
function entry(id: string, kind: ContentEntry['kind'], label: string, doc: object, status: ContentEntry['status'] = 'draft') {
  return {
    id, kind, label, rev: 2, status, doc: { id, ...doc }, editedAt: at,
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
  type StationRow = { id: string; name: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };
  const stationRows: StationRow[] = [];
  const calls: Array<{ id: string; body: { baseRev: number; doc: Record<string, unknown> } }> = [];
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
    if (url.pathname.endsWith('/content/audio/queue')) return send({ id: '44444444-4444-4444-8444-444444444444' }, 201);
    if (url.pathname.endsWith('/content/stations') && request.method() === 'GET') return send({ items: stationRows });
    if (url.pathname.endsWith('/content/stations') && request.method() === 'POST') {
      const body = request.postDataJSON() as { name: string };
      const created: StationRow = { id: '66666666-6666-4666-8666-666666666666', name: body.name, createdAt: at, lastUsedAt: null, revokedAt: null };
      stationRows.unshift(created);
      return send({ ...created, token: 'bct_st_' + 'a'.repeat(43) }, 201);
    }
    const stationRevoke = url.pathname.match(/\/content\/stations\/([0-9a-f-]+)\/revoke$/);
    if (stationRevoke) {
      const row = stationRows.find((station) => station.id === stationRevoke[1]);
      if (!row) return send({ error: 'not_found' }, 404);
      row.revokedAt = at;
      return send(row);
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
      if (body.baseRev !== item.rev) return send({ error: 'stale' }, 409);
      Object.assign(item, { doc: body.doc, rev: item.rev + 1, status: 'draft' });
    }
    return send({ current: item, approved, revisions: [item] });
  });
  return calls;
}

test('soạn từ, xếp unit và bài, xem trước nội dung nháp', async ({ page }) => {
  page.setDefaultTimeout(10_000);
  const calls = await mockContent(page);
  const shots = process.env.E2E_CONTENT_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const screenshot = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), animations: 'disabled', scale: 'css' });
  };
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Nội dung', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Phát hành', exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Loại nội dung', exact: true }).selectOption('word');
  await page.getByLabel('Tìm nội dung').fill('ca tim');
  await page.getByRole('button', { name: /cà tím.*w801/ }).click();
  await expect(page.getByLabel('Tiếng Việt', { exact: true })).toHaveValue('cà tím');
  await screenshot('01-noi-dung.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel('Tiếng Việt', { exact: true }).fill('cà tím Nhật');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản chỉnh sửa.' })).toBeVisible();
  expect(calls[0]).toMatchObject({ id: 'w801', body: { baseRev: 2, doc: { vi: 'cà tím Nhật' } } });

  await page.getByRole('button', { name: 'Chủ đề và bài học', exact: true }).click();
  await page.getByRole('button', { name: /Đi chợ cùng Cu Tít.*u801/ }).click();
  await expect(page.getByRole('button', { name: 'Xem trước', exact: true })).toBeEnabled();
  await screenshot('02-unit-va-bai.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Đưa Bữa cơm gia đình lên' }).click();
  await page.getByRole('button', { name: 'Lưu thứ tự chủ đề' }).click();
  await expect.poll(() => calls[1]).toMatchObject({ id: 'vi-a1', body: { baseRev: 2, doc: { unitIds: ['u802', 'u801'] } } });

  await page.getByRole('button', { name: 'Đưa Hỏi giá lên' }).click();
  await page.getByRole('button', { name: 'Đưa 2. Nghe chọn từ lên' }).click();
  await page.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('meaning');
  await page.getByLabel('Tìm từ', { exact: true }).fill('bi do');
  await page.getByRole('button', { name: /bí đỏ.*w803/ }).click();
  await page.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect.poll(() => calls[2]).toMatchObject({ id: 'u801', body: { baseRev: 2, doc: { lessons: [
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
  await page.getByRole('button', { name: 'Nội dung', exact: true }).click();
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
  const openRelease = () => page.getByRole('button', { name: 'Phát hành', exact: true }).click();
  await openRelease();
  await expect(page.getByRole('button', { name: 'Phát hành ngay' })).toBeEnabled();
  await expect(page.getByText('Đang dùng', { exact: true })).toBeVisible();
  await screenshot('01-xem-truoc-va-lich-su.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Quay lại bản 3' }).click();
  const dialog = page.getByRole('dialog', { name: 'Quay lại bản 3?' });
  await expect(dialog).toBeVisible();
  await screenshot('02-xac-nhan-quay-lai.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Xác nhận quay lại' }).click();
  await expect(page.getByText('Đã phát hành bản 5 từ bản 3.')).toBeVisible();
  await expect(page.getByText('Phát hành lại từ bản 3')).toBeVisible();

  const preview: ReleasePreview = releases.preview;
  preview.errors.push({ from: 'w801', to: 'm99', reason: 'broken_ref', itemId: 'w801', label: 'cà tím' });
  await page.getByRole('button', { name: 'Nội dung', exact: true }).click();
  await openRelease();
  await expect(page.getByRole('heading', { name: 'Cần sửa trước khi phát hành' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Phát hành ngay' })).toBeDisabled();
  await screenshot('03-can-sua-truoc-khi-phat-hanh.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Mở mục cà tím' }).click();
  await expect(page.getByLabel('Tiếng Việt', { exact: true })).toHaveValue('cà tím');
});

function wavBytes(): Buffer {
  const samples = 24_000;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(buf.length - 8, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(24_000, 24); buf.writeUInt32LE(48_000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40);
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
  await mockContent(page, releases);
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Nội dung', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại nội dung', exact: true }).selectOption('word');
  await page.getByLabel('Tìm nội dung').fill('bi do');
  await page.getByRole('button', { name: /bí đỏ.*w803/ }).click();
  await expect(page.getByText('Chưa có bản ghi cho chữ này.')).toBeVisible();
  await screenshot('01-chua-co-ban-ghi.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByLabel('Tìm nội dung').fill('ca tim');
  await page.getByRole('button', { name: /cà tím.*w801/ }).click();
  await expect(page.locator('audio')).toHaveCount(2);
  await expect(page.locator('audio').first()).toHaveAttribute('src', new RegExp(`/audio/${'a'.repeat(64)}\\.wav$`));
  await expect(page.locator('fieldset.audio-panel .badge', { hasText: 'Chờ duyệt' })).toBeVisible();
  await screenshot('02-ban-ghi-cho-duyet.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(page.getByText('Đã lưu.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(2);

  await page.getByLabel('Tải tệp âm thanh lên').setInputFiles({ name: 'ca-tim.wav', mimeType: 'audio/wav', buffer: wavBytes() });
  await expect(page.getByText('Đã gửi bản ghi mới. Hãy nhờ người khác nghe và duyệt.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(3);

  await page.getByRole('button', { name: 'Đưa vào hàng chờ trạm' }).click();
  await expect(page.getByText('Đã đưa vào hàng chờ trạm dựng âm thanh.')).toBeVisible();
  await screenshot('03-da-tai-va-dua-vau-hang-cho.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('trạm dựng âm thanh: tạo trạm hiện mã một lần, thu hồi có xác nhận', async ({ page }) => {
  const releases = {
    preview: { changedUnits: [], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false },
    history: [],
  } satisfies { preview: ReleasePreview; history: ReleaseHistory['items'] };
  const shots = process.env.E2E_STATION_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const screenshot = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  };
  page.setDefaultTimeout(10_000);
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockContent(page, releases);
  await page.goto(`http://localhost:${ADMIN_PORT}/`);
  await page.getByRole('button', { name: 'Trạm dựng âm thanh', exact: true }).click();
  await expect(page.getByText('Chưa có trạm dựng âm thanh nào.')).toBeVisible();
  await screenshot('01-chua-co-tram.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByLabel('Tên trạm (ví dụ: Máy nhóm)').fill('Máy nhóm');
  await page.getByRole('button', { name: 'Tạo trạm', exact: true }).click();
  await expect(page.getByText('bct_st_' + 'a'.repeat(43))).toBeVisible();
  await expect(page.getByText('Mã trạm chỉ hiện một lần này.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Sao chép mã trạm/ })).toBeVisible();
  await expect(page.getByText('Máy nhóm', { exact: true })).toBeVisible();
  await screenshot('02-da-tao-ma-tram.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Thu hồi trạm Máy nhóm' }).click();
  const dialog = page.getByRole('dialog', { name: 'Thu hồi trạm Máy nhóm?' });
  await expect(dialog).toBeVisible();
  await screenshot('03-xac-nhan-thu-hoi.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Xác nhận thu hồi' }).click();
  await expect(page.getByText('Đã thu hồi', { exact: true })).toBeVisible();
  await expect(page.getByText('Đã thu hồi trạm Máy nhóm.')).toBeVisible();
});
