import { expect, test, type Locator, type Page, type Response as PwResponse } from '@playwright/test';
import { ADMIN_ORIGIN, GW, createGatewayHarness, dismissGuide, enrollStaff, png, shot } from './gateway';
import { openNav } from './helpers';

const ENABLED = process.env.E2E_TTS_LOCAL === '1';
const TTS_BASE_URL = process.env.TTS_BASE_URL?.trim() || 'http://127.0.0.1:8765/v1';
const TTS_OWNER = 'tts.local.thu';
const REGIONS = ['north', 'central', 'south'] as const;
type Region = (typeof REGIONS)[number];

/**
 * Cấu hình local trong apps/gateway/src/config.ts:
 * - CONTENT_TTS_PROVIDER='local' (bắt buộc để bật nút "Tạo âm thanh" dùng tools/tts-local/server.py)
 * - TTS_BASE_URL (mặc định http://127.0.0.1:8765/v1)
 * - TTS_MODEL / TTS_VOICE_NORTH / TTS_VOICE_CENTRAL / TTS_VOICE_SOUTH có mặc định khớp server.py;
 *   chuyển tiếp nếu người chạy đặt biến môi trường.
 * - Timeout provider mặc định CONTENT_TTS_MAX_PROVIDER_MS (120s), client 150s (không có biến env riêng).
 */
const ttsEnv: Record<string, string | undefined> = {
  CONTENT_TTS_PROVIDER: 'local',
  TTS_BASE_URL,
};
for (const key of ['TTS_MODEL', 'TTS_VOICE_NORTH', 'TTS_VOICE_CENTRAL', 'TTS_VOICE_SOUTH'] as const) {
  const value = process.env[key]?.trim();
  if (value) ttsEnv[key] = value;
}

const harness = createGatewayHarness('admin-tts-local-', ttsEnv);

async function checkLocalTtsHealth(): Promise<void> {
  const healthUrl = `${TTS_BASE_URL.replace(/\/+$/, '').replace(/\/v1$/, '')}/health`;
  let res: Response;
  try {
    res = await fetch(healthUrl, { signal: AbortSignal.timeout(5_000) });
  } catch (err) {
    throw new Error(`Không kết nối được máy chủ VieNeu tại ${healthUrl}. Hãy bật tools/tts-local/server.py trước. (${String(err)})`);
  }
  if (!res.ok) throw new Error(`Máy chủ VieNeu ${healthUrl} trả HTTP ${res.status}`);
}

async function waitForAudioList(page: Page, text: string, region: Region): Promise<PwResponse> {
  return page.waitForResponse(
    (res) => {
      if (res.request().method() !== 'GET') return false;
      const url = new URL(res.url());
      return url.pathname === '/admin/v1/content/audio'
        && url.searchParams.get('text') === text
        && url.searchParams.get('dialect') === region;
    },
    { timeout: 15_000 },
  );
}

function trackAudioWavs(page: Page): Map<string, Promise<Buffer>> {
  const wavs = new Map<string, Promise<Buffer>>();
  const prefix = `${GW}/admin/v1/content/audio/`;
  page.on('response', (res) => {
    if (res.request().method() !== 'GET' || res.status() !== 200 || !res.url().startsWith(prefix)) return;
    const match = /^([a-f0-9]{64})\.wav$/.exec(res.url().slice(prefix.length));
    if (match) wavs.set(match[1]!, res.body());
  });
  return wavs;
}

function assertWavBuffer(buf: Buffer, label: string): void {
  expect(buf.byteLength, `Kích thước WAV ${label}`).toBeGreaterThan(44);
  expect(buf.toString('ascii', 0, 4), `Header RIFF ${label}`).toBe('RIFF');
  expect(buf.toString('ascii', 8, 12), `Header WAVE ${label}`).toBe('WAVE');
}

async function assertPlayableAudio(audio: Locator, key: string, wavs: Map<string, Promise<Buffer>>, label: string): Promise<number> {
  const el = audio.locator('audio').first();
  await expect(el).toBeVisible({ timeout: 15_000 });
  // CSP của apps/admin không cho fetch blob: (connect-src chỉ mở Gateway), nên kiểm byte WAV từ response
  // và kiểm độ dài phát thật qua metadata của thẻ <audio> (media-src có blob:).
  await expect.poll(async () => (await el.getAttribute('src')) ?? '', { timeout: 20_000 }).toMatch(/^blob:/);
  await expect.poll(() => wavs.has(key), { timeout: 20_000 }).toBe(true);
  assertWavBuffer(await wavs.get(key)!, label);
  const duration = await el.evaluate(async (node) => {
    const media = node as HTMLAudioElement;
    if (media.readyState >= 1 && Number.isFinite(media.duration) && media.duration > 0) return media.duration;
    return await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Hết giờ chờ loadedmetadata')), 15_000);
      const cleanup = () => {
        clearTimeout(timer);
        media.removeEventListener('loadedmetadata', onMeta);
        media.removeEventListener('error', onErr);
      };
      const onMeta = () => { cleanup(); resolve(media.duration); };
      const onErr = () => { cleanup(); reject(new Error(`Lỗi tải audio: ${media.error?.message ?? media.error?.code ?? 'unknown'}`)); };
      media.addEventListener('loadedmetadata', onMeta);
      media.addEventListener('error', onErr);
      media.preload = 'metadata';
      media.load();
    });
  });
  expect(Number.isFinite(duration) && duration > 0, `Độ dài audio ${label}`).toBe(true);
  return duration;
}

async function synthesizeApproveAllRegions(
  page: Page,
  wavs: Map<string, Promise<Buffer>>,
  text: string,
  shotPrefix: string,
): Promise<Record<Region, string>> {
  const audio = page.locator('fieldset.audio-panel');
  await expect(audio).toBeVisible({ timeout: 15_000 });
  const keys = {} as Record<Region, string>;

  for (const region of REGIONS) {
    const select = audio.locator('select');
    const current = await select.inputValue();
    if (current !== region) {
      const listLoaded = waitForAudioList(page, text, region);
      await select.selectOption(region);
      await listLoaded;
    } else {
      await expect(audio.locator('.content-inline-empty, ul.content-order').first()).toBeVisible({ timeout: 15_000 });
    }

    const synthResPromise = page.waitForResponse(
      (res) => res.url() === `${GW}/admin/v1/content/audio/synthesize` && res.request().method() === 'POST',
      { timeout: 180_000 },
    );
    const listRefreshPromise = waitForAudioList(page, text, region).catch(() => undefined);
    await audio.getByRole('button', { name: 'Tạo âm thanh', exact: true }).click();
    const synthRes = await synthResPromise;
    expect(synthRes.status(), `Tạo âm thanh “${text}” (${region})`).toBe(201);
    const synth = (await synthRes.json()) as { id: string; key: string; dialect: string; status: string };
    expect(synth.dialect).toBe(region);
    expect(synth.status).toBe('in_review');
    expect(synth.key).toMatch(/^[a-f0-9]{64}$/);
    await listRefreshPromise;
    await expect(audio.getByText(/Đã tạo âm thanh/)).toBeVisible({ timeout: 15_000 });

    await assertPlayableAudio(audio, synth.key, wavs, `${text} (${region})`);

    const approvePromise = page.waitForResponse(
      (res) => res.url() === `${GW}/admin/v1/content/audio/${synth.id}/approve` && res.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await audio.getByRole('button', { name: 'Duyệt', exact: true }).click();
    expect((await approvePromise).status()).toBe(200);
    await expect(audio.getByText('Đã duyệt', { exact: true })).toBeVisible({ timeout: 15_000 });

    await audio.scrollIntoViewIfNeeded();
    await shot(page, `${shotPrefix}-${region}`);
    keys[region] = synth.key;
  }

  return keys;
}

async function expectPreviewPlaysKey(
  page: Page,
  text: string,
  region: Region,
  expectedKey: string,
  clickListen: () => Promise<void>,
): Promise<void> {
  const listPromise = waitForAudioList(page, text, region);
  const wavPromise = page.waitForResponse(
    (res) => res.url() === `${GW}/admin/v1/content/audio/${expectedKey}.wav` && res.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await clickListen();
  const [listRes, wavRes] = await Promise.all([listPromise, wavPromise]);
  expect(listRes.status()).toBe(200);
  const { items } = (await listRes.json()) as { items: Array<{ key: string; dialect: string; status: string }> };
  expect(items.some((item) => item.key === expectedKey && item.dialect === region && item.status === 'approved')).toBe(true);
  expect(wavRes.status()).toBe(200);
  expect((await wavRes.body()).byteLength).toBeGreaterThan(44);
}

test.describe('tạo âm thanh VieNeu local', () => {
  test.skip(!ENABLED, 'Đặt E2E_TTS_LOCAL=1 (và bật tools/tts-local/server.py) để chạy.');

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await checkLocalTtsHealth();
    harness.init();
    await harness.start();
    await harness.waitForSeeded();
    await harness.stop();
    harness.grant(TTS_OWNER, 'owner');
    await harness.start();
  });

  test.afterAll(async () => {
    await harness.cleanup();
  });

  test('tạo tiếng mẫu và câu, sinh âm thanh Bắc/Trung/Nam, duyệt, rồi xem trước đúng miền', async ({ page }) => {
    test.setTimeout(15 * 60_000);
    page.setDefaultTimeout(15_000);
    const syllableText = 'bà';
    const sentenceTokens = ['Chào', 'bà'] as const;
    const sentenceText = sentenceTokens.join(' ');
    const wavs = trackAudioWavs(page);

    await page.goto(ADMIN_ORIGIN);
    await enrollStaff(page, TTS_OWNER, harness.password, harness.invites.get(TTS_OWNER)!);
    await dismissGuide(page);
    await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');

    const create = page.getByRole('combobox', { name: 'Soạn mục mới' });
    await create.selectOption('media');
    await page.getByRole('button', { name: 'Tải lên', exact: true }).click();
    await page.getByLabel('Tệp ảnh').setInputFiles({ name: 'ba.png', mimeType: 'image/png', buffer: png() });
    await page.getByLabel('Mô tả ảnh tiếng Việt').fill('Hình minh họa tiếng bà');
    await page.getByLabel('Mô tả ảnh tiếng Anh').fill('Illustration for grandmother');
    const upload = page.waitForResponse((res) => res.url().endsWith('/media/upload'));
    await page.getByRole('button', { name: 'Lưu tranh' }).click();
    const uploadRes = await upload;
    expect(uploadRes.status()).toBe(200);
    const imageId = ((await uploadRes.json()) as { current: { id: string } }).current.id;

    // 1) Tạo một tiếng mẫu và sinh âm thanh đủ 3 miền.
    await create.selectOption('syllable');
    await page.getByLabel('Tiếng Việt', { exact: true }).fill(syllableText);
    await page.getByLabel('Tiếng Anh', { exact: true }).fill('grandmother');
    const pickRef = async (label: RegExp, id: string) => {
      await page.getByRole('searchbox', { name: label }).fill(id);
      await page.locator('.content-results').getByText(id, { exact: true }).click();
    };
    await pickRef(/^Tìm âm đầu$/i, 'l2');
    await pickRef(/^Tìm vần$/i, 'l1');
    await page.getByLabel('Thanh điệu', { exact: true }).selectOption('huyen');
    await pickRef(/^Tìm tranh$/i, imageId);
    const saveSyllable = page.waitForResponse(
      (res) => res.url().endsWith('/content/items') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
    const syllableRes = await saveSyllable;
    expect(syllableRes.status()).toBe(200);
    const syllableId = ((await syllableRes.json()) as { current: { id: string } }).current.id;
    const syllableKeys = await synthesizeApproveAllRegions(page, wavs, syllableText, 'tts-tieng');

    // 2) Tạo một câu và sinh âm thanh đủ 3 miền.
    await create.selectOption('sentence');
    await page.getByLabel('Chủ đề', { exact: true }).fill('Chào hỏi');
    await page.getByLabel('Cấp độ', { exact: true }).fill('1');
    await page.getByLabel('Bản dịch', { exact: true }).fill('Hello, grandmother.');
    await page.getByLabel('1. Mảnh câu', { exact: true }).fill(sentenceTokens[0]);
    await page.getByLabel('1. Nhãn từ loại', { exact: true }).fill('V');
    await page.getByRole('button', { name: 'Thêm mảnh câu', exact: true }).click();
    await page.getByLabel('2. Mảnh câu', { exact: true }).fill(sentenceTokens[1]);
    await page.getByLabel('2. Nhãn từ loại', { exact: true }).fill('O');
    await page.getByLabel(/^Thứ tự đáp án/).fill('1, 2');
    const saveSentence = page.waitForResponse(
      (res) => res.url().endsWith('/content/items') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
    const sentenceRes = await saveSentence;
    expect(sentenceRes.status()).toBe(200);
    const sentenceId = ((await sentenceRes.json()) as { current: { id: string } }).current.id;
    const sentenceKeys = await synthesizeApproveAllRegions(page, wavs, sentenceText, 'tts-cau');

    // 3) Xem trước bài dùng tiếng và câu vừa tạo (chọn u0al2 "ă và â", không lưu đè bài gốc).
    await page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Lộ trình', exact: true }).click();
    const unitsPanel = page.locator('.content-layout > section').first();
    await unitsPanel.locator('button.item').filter({ has: page.getByText('u0a', { exact: true }) }).click();
    await page.getByRole('button', { name: /^ă và â\s/ }).click();

    const lesson = page.locator('.content-lesson');
    const rows = lesson.locator('.content-order-row');
    const initialCount = await rows.count();

    await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('teach');
    await lesson.getByRole('combobox', { name: 'Nội dung bài tập' }).selectOption('syllable');
    await lesson.locator('.content-add').getByRole('searchbox').fill(syllableId);
    await lesson.locator('.content-add .content-results').getByText(syllableId, { exact: true }).click();
    await lesson.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
    await expect(rows).toHaveCount(initialCount + 1);

    await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('build');
    await lesson.locator('.content-add').getByRole('searchbox').fill(sentenceId);
    await lesson.locator('.content-add .content-results').getByText(sentenceId, { exact: true }).click();
    await lesson.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
    await expect(rows).toHaveCount(initialCount + 2);

    await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
    const preview = page.getByRole('dialog');
    await expect(preview.locator('.content-preview.cu')).toBeVisible({ timeout: 20_000 });

    // Đi tới bài Làm quen (teach) của tiếng mẫu.
    for (let i = 0; i < initialCount; i++) {
      await preview.getByRole('button', { name: 'Bài tập sau' }).click();
    }
    await expect(preview.getByText(`Bài tập ${initialCount + 1}/${initialCount + 2}`, { exact: true })).toBeVisible();
    const dialectSelect = preview.getByLabel('Miền');
    for (const region of REGIONS) {
      await dialectSelect.selectOption(region);
      await expect(preview.getByRole('heading', { name: syllableText, exact: true })).toBeVisible();
      await expectPreviewPlaysKey(page, syllableText, region, syllableKeys[region], () =>
        preview.getByRole('button', { name: 'Nghe', exact: true }).click(),
      );
      await shot(page, `tts-xem-truoc-tieng-${region}`);
    }

    // Đi tới bài Xếp câu (build) của câu vừa tạo.
    await preview.getByRole('button', { name: 'Bài tập sau' }).click();
    await expect(preview.getByText(`Bài tập ${initialCount + 2}/${initialCount + 2}`, { exact: true })).toBeVisible();
    for (const region of REGIONS) {
      await dialectSelect.selectOption(region);
      const bank = preview.getByRole('group', { name: 'Các từ để ghép' });
      for (const word of sentenceTokens) {
        await bank.getByRole('button', { name: word, exact: true }).click();
      }
      await preview.getByRole('button', { name: 'Kiểm tra', exact: true }).click();
      await expectPreviewPlaysKey(page, sentenceText, region, sentenceKeys[region], () =>
        preview.getByRole('button', { name: 'Nghe câu', exact: true }).click(),
      );
      await shot(page, `tts-xem-truoc-cau-${region}`);
    }

    await preview.getByRole('button', { name: 'Đóng xem trước' }).click();
  });
});
