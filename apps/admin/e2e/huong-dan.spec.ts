import { expect, test, type Locator, type Page, type Response as PwResponse } from '@playwright/test';
import {
  ADMIN_ORIGIN,
  GW,
  checkTraceCss,
  createGatewayHarness,
  dismissGuide,
  enrollStaff,
  png,
  shot,
} from './gateway';
import { openNav } from './helpers';

const ENABLED = process.env.E2E_HUONG_DAN === '1';
const TTS_BASE_URL = process.env.TTS_BASE_URL?.trim() || 'http://127.0.0.1:8765/v1';
const GUIDE_OWNER = 'quan.tri.mau';
const REGIONS = ['north', 'central', 'south'] as const;
type Region = (typeof REGIONS)[number];

const ttsEnv: Record<string, string | undefined> = {
  CONTENT_TTS_PROVIDER: 'local',
  TTS_BASE_URL,
};
for (const key of ['TTS_MODEL', 'TTS_VOICE_NORTH', 'TTS_VOICE_CENTRAL', 'TTS_VOICE_SOUTH'] as const) {
  const value = process.env[key]?.trim();
  if (value) ttsEnv[key] = value;
}

const harness = createGatewayHarness('admin-huong-dan-', ttsEnv);

type BadgeSide = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'left' | 'right';
type StepMark = {
  locator: Locator;
  number: number;
  side?: BadgeSide;
  pad?: number;
};
type OverlayRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  number: number;
  side: BadgeSide;
  pad: number;
};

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

async function clearOverlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.getElementById('hd-overlay')?.remove();
  });
}

const DEFAULT_VIEWPORT = { width: 1280, height: 800 };
const CAPTURE_MARGIN = 60;

async function waitFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function measureMarks(name: string, marks: StepMark[]): Promise<OverlayRect[]> {
  const rects: OverlayRect[] = [];
  for (const mark of marks) {
    await expect(mark.locator).toBeVisible({ timeout: 15_000 });
    const box = await mark.locator.boundingBox();
    if (!box) throw new Error(`Không lấy được boundingBox cho bước ${mark.number} (${name}).`);
    rects.push({
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      number: mark.number,
      side: mark.side ?? 'top-left',
      pad: mark.pad ?? 5,
    });
  }
  return rects;
}

function getUnionBounds(rects: OverlayRect[]): { minX: number; minY: number; maxX: number; maxY: number } {
  return {
    minX: Math.min(...rects.map((r) => r.x)),
    minY: Math.min(...rects.map((r) => r.y)),
    maxX: Math.max(...rects.map((r) => r.x + r.width)),
    maxY: Math.max(...rects.map((r) => r.y + r.height)),
  };
}

function isBoxInViewport(rect: OverlayRect, viewport: { width: number; height: number }): boolean {
  return rect.x >= 0
    && rect.y >= 0
    && rect.x + rect.width <= viewport.width
    && rect.y + rect.height <= viewport.height;
}

/**
 * Vẽ khung viền đỏ và số thứ tự (1, 2, 3...) lên đúng các nút/ô cần bấm bằng `pointer-events: none`,
 * chụp ảnh viewport 1280x800 vào `E2E_SHOTS`, rồi xóa lớp phủ ngay sau khi chụp.
 * Nếu vùng bao tất cả marks vượt ngoài khung nhìn thì tạm tăng chiều cao viewport để chụp trọn rồi trả về 1280x800.
 * Số thứ tự luôn đặt ngoài khung viền để không che chữ của nút/ô.
 */
async function captureStep(page: Page, name: string, marks: StepMark[], scrollFirst = true): Promise<void> {
  if (scrollFirst && marks[0]) {
    await marks[0].locator.scrollIntoViewIfNeeded();
  }
  await waitFrames(page);

  let viewport = page.viewportSize() ?? DEFAULT_VIEWPORT;
  let resized = false;

  try {
    let rects = await measureMarks(name, marks);

    if (rects.length > 0 && rects.some((r) => !isBoxInViewport(r, viewport))) {
      const { minY, maxY } = getUnionBounds(rects);
      const neededHeight = Math.max(DEFAULT_VIEWPORT.height, Math.ceil(maxY - minY + CAPTURE_MARGIN * 2));
      if (neededHeight > viewport.height) {
        viewport = { width: DEFAULT_VIEWPORT.width, height: neededHeight };
        await page.setViewportSize(viewport);
        resized = true;
        await waitFrames(page);
        rects = await measureMarks(name, marks);
      }

      if (rects.some((r) => !isBoxInViewport(r, viewport))) {
        const bounds = getUnionBounds(rects);
        const deltaY = bounds.minY < 0
          ? bounds.minY - CAPTURE_MARGIN
          : bounds.maxY > viewport.height
            ? bounds.maxY - (viewport.height - CAPTURE_MARGIN)
            : 0;
        if (deltaY !== 0) {
          await page.evaluate((dy: number) => window.scrollBy(0, dy), deltaY);
          await waitFrames(page);
          rects = await measureMarks(name, marks);
        }
      }

      if (rects.some((r) => !isBoxInViewport(r, viewport))) {
        for (let i = 0; i < marks.length; i++) {
          const rect = rects[i];
          const mark = marks[i];
          if (rect && mark && !isBoxInViewport(rect, viewport)) {
            await mark.locator.scrollIntoViewIfNeeded();
          }
        }
        await waitFrames(page);
        rects = await measureMarks(name, marks);
      }
    }

    for (const r of rects) {
      if (!isBoxInViewport(r, viewport)) {
        throw new Error(
          `Bước ${r.number} (${name}) nằm ngoài khung ${viewport.width}x${viewport.height}: `
          + `x=${r.x.toFixed(1)}, y=${r.y.toFixed(1)}, w=${r.width.toFixed(1)}, h=${r.height.toFixed(1)}.`,
        );
      }
    }

    await page.evaluate((items: OverlayRect[]) => {
      document.getElementById('hd-overlay')?.remove();

      const overlay = document.createElement('div');
      overlay.id = 'hd-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      overlay.setAttribute('popover', 'manual');
      Object.assign(overlay.style, {
        position: 'fixed',
        inset: '0',
        width: '100vw',
        height: '100vh',
        margin: '0',
        padding: '0',
        border: '0',
        background: 'transparent',
        overflow: 'visible',
        pointerEvents: 'none',
        zIndex: '2147483647',
      });

      const badgeSize = 26;
      const gap = 4;

      for (const item of items) {
        const left = Math.max(2, item.x - item.pad);
        const top = Math.max(2, item.y - item.pad);
        const right = Math.min(window.innerWidth - 2, item.x + item.width + item.pad);
        const bottom = Math.min(window.innerHeight - 2, item.y + item.height + item.pad);
        const width = Math.max(4, right - left);
        const height = Math.max(4, bottom - top);

        const boxEl = document.createElement('div');
        Object.assign(boxEl.style, {
          position: 'fixed',
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          height: `${height}px`,
          border: '3px solid #dc2626',
          borderRadius: '10px',
          background: 'transparent',
          boxShadow: '0 0 0 2px rgba(255, 255, 255, 0.94), 0 4px 12px rgba(220, 38, 38, 0.28)',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        });
        overlay.appendChild(boxEl);

        let bx = left - 6;
        let by = top - badgeSize - gap;

        switch (item.side) {
          case 'top-left':
            bx = left - 4;
            by = top >= badgeSize + gap + 2 ? top - badgeSize - gap : bottom + gap;
            break;
          case 'top-right':
            bx = right - badgeSize + 4;
            by = top >= badgeSize + gap + 2 ? top - badgeSize - gap : bottom + gap;
            break;
          case 'bottom-left':
            bx = left - 4;
            by = bottom + badgeSize + gap <= window.innerHeight - 2 ? bottom + gap : top - badgeSize - gap;
            break;
          case 'bottom-right':
            bx = right - badgeSize + 4;
            by = bottom + badgeSize + gap <= window.innerHeight - 2 ? bottom + gap : top - badgeSize - gap;
            break;
          case 'left':
            bx = left >= badgeSize + gap + 2 ? left - badgeSize - gap : right + gap;
            by = top + height / 2 - badgeSize / 2;
            break;
          case 'right':
            bx = right + badgeSize + gap <= window.innerWidth - 2 ? right + gap : left - badgeSize - gap;
            by = top + height / 2 - badgeSize / 2;
            break;
        }

        bx = Math.max(4, Math.min(window.innerWidth - badgeSize - 4, bx));
        by = Math.max(4, Math.min(window.innerHeight - badgeSize - 4, by));

        const badge = document.createElement('div');
        badge.textContent = String(item.number);
        Object.assign(badge.style, {
          position: 'fixed',
          left: `${bx}px`,
          top: `${by}px`,
          width: `${badgeSize}px`,
          height: `${badgeSize}px`,
          borderRadius: '999px',
          background: '#dc2626',
          color: '#ffffff',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '14px',
          fontWeight: '700',
          lineHeight: `${badgeSize - 4}px`,
          textAlign: 'center',
          border: '2px solid #ffffff',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.25)',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        });
        overlay.appendChild(badge);
      }

      const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
      host.appendChild(overlay);
      const popoverOverlay = overlay as HTMLElement & { showPopover?: () => void };
      if (typeof popoverOverlay.showPopover === 'function') {
        try {
          popoverOverlay.showPopover();
        } catch {
          /* giữ nguyên trong top dialog / body nếu popover không khả dụng */
        }
      }
    }, rects);

    try {
      await shot(page, name);
    } finally {
      await clearOverlay(page);
    }
  } finally {
    if (resized) {
      await page.setViewportSize(DEFAULT_VIEWPORT);
    }
  }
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

async function assertPlayableAudio(audio: Locator, key: string, wavs: Map<string, Promise<Buffer>>, label: string): Promise<void> {
  const el = audio.locator('audio').first();
  await expect(el).toBeVisible({ timeout: 15_000 });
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
}

test.use({ viewport: { width: 1280, height: 800 } });

test.describe('ảnh hướng dẫn các màn quản trị mới', () => {
  test.skip(!ENABLED, 'Đặt E2E_HUONG_DAN=1 (và bật tools/tts-local/server.py) để chạy.');

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await checkLocalTtsHealth();
    harness.init();
    await harness.start();
    await harness.waitForSeeded();
    await harness.stop();
    harness.grant(GUIDE_OWNER, 'owner');
    await harness.start();
  });

  test.afterAll(async () => {
    await harness.cleanup();
  });

  test('chụp 5 việc quản trị kèm khoanh đỏ và đánh số bước', async ({ page }) => {
    test.setTimeout(15 * 60_000);
    page.setDefaultTimeout(15_000);
    await page.setViewportSize({ width: 1280, height: 800 });

    const publishCalls: string[] = [];
    page.on('request', (req) => {
      if (req.method() !== 'GET' && /\/content\/release/.test(req.url())) {
        publishCalls.push(`${req.method()} ${req.url()}`);
      }
    });

    const wavs = trackAudioWavs(page);
    await page.goto(ADMIN_ORIGIN);
    await enrollStaff(page, GUIDE_OWNER, harness.password, harness.invites.get(GUIDE_OWNER)!);
    await dismissGuide(page);

    const subNav = page.getByRole('navigation', { name: 'Chế độ xem trong trang' });
    const unitsPanel = page.locator('.content-layout > section').first();
    const detailPanel = page.locator('.content-detail');
    const lesson = page.locator('.content-lesson');
    const preview = page.getByRole('dialog');

    // =========================================================================
    // Việc 1: Thêm dạng bài vào một bài (chương Nguyên âm, KHÔNG phải "a và o"),
    //         sắp xếp, xem trước, lưu.
    // =========================================================================
    await openNav(page, 'Bài học', 'Soạn', 'Lộ trình');
    const unitVowel = unitsPanel.locator('button.item').filter({ has: page.getByText('u0a', { exact: true }) });
    await unitVowel.click();
    const lessonAa = page.getByRole('button', { name: /^ă và â\s/ });
    await expect(lessonAa).toBeVisible();

    await captureStep(page, 'hd-1-1-chon-chuong-bai', [
      { locator: subNav.getByRole('button', { name: 'Lộ trình', exact: true }), number: 1, side: 'bottom-right' },
      { locator: unitVowel, number: 2, side: 'left' },
      { locator: lessonAa, number: 3, side: 'left' },
    ], false);

    await lessonAa.click();
    const rows = lesson.locator('.content-order-row');
    const initialCount = await rows.count();

    const typeSelect = lesson.getByRole('combobox', { name: 'Chọn dạng bài' });
    await typeSelect.selectOption('meaning');
    const wordSearch = lesson.locator('.content-add').getByRole('searchbox', { name: 'Tìm từ' });
    await wordSearch.fill('w1');
    await lesson.locator('.content-add .content-results').getByText('w1', { exact: true }).click();
    const addExBtn = lesson.getByRole('button', { name: 'Thêm bài tập', exact: true });
    await expect(addExBtn).toBeEnabled();

    await captureStep(page, 'hd-1-2-them-dang-bai', [
      { locator: typeSelect, number: 1, side: 'top-right' },
      { locator: wordSearch, number: 2, side: 'top-right' },
      { locator: addExBtn, number: 3, side: 'right' },
    ]);

    await addExBtn.click();
    await expect(rows).toHaveCount(initialCount + 1);

    const newPos = initialCount + 1;
    const newRow = rows.nth(newPos - 1);
    const addedName = (await newRow.locator('strong').innerText()).replace(/^\d+\. /, '');
    const moveUpBtn = newRow.getByRole('button', { name: `Đưa ${newPos}. ${addedName} lên` });
    const moveDownBtn = newRow.getByRole('button', { name: `Đưa ${newPos}. ${addedName} xuống` });

    await captureStep(page, 'hd-1-3-sap-xep-bai', [
      { locator: moveUpBtn, number: 1, side: 'top-left' },
      { locator: moveDownBtn, number: 2, side: 'top-right' },
    ]);

    if (newPos > 1) {
      await moveUpBtn.click();
      await expect(rows.nth(newPos - 2).locator('strong')).toHaveText(`${newPos - 1}. ${addedName}`);
    }

    await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
    await expect(preview.locator('.content-preview.cu')).toBeVisible({ timeout: 20_000 });

    await captureStep(page, 'hd-1-4-xem-truoc', [
      { locator: preview.getByLabel('Miền'), number: 1, side: 'right' },
      { locator: preview.getByRole('button', { name: 'Bài tập sau' }), number: 2, side: 'left' },
      { locator: preview.getByRole('button', { name: 'Đóng xem trước' }), number: 3, side: 'left' },
    ], false);

    await preview.getByRole('button', { name: 'Đóng xem trước' }).click();
    await expect(preview).toHaveCount(0);

    const saveUnitBtn = detailPanel.getByRole('button', { name: 'Lưu', exact: true });
    await expect(saveUnitBtn).toBeEnabled();
    await captureStep(page, 'hd-1-5-luu-bai', [
      { locator: saveUnitBtn, number: 1, side: 'right' },
    ]);

    const unitSaved1 = page.waitForResponse(
      (res) => res.url() === `${GW}/admin/v1/content/items/u0a` && res.request().method() === 'PUT',
    );
    await saveUnitBtn.click();
    expect((await unitSaved1).status()).toBe(200);
    await expect(detailPanel.getByRole('status').filter({ hasText: 'Đã lưu bản chỉnh sửa.' })).toBeVisible();

    // =========================================================================
    // Việc 2: Thêm tiếng mẫu mới kèm tải tranh.
    // =========================================================================
    await subNav.getByRole('button', { name: 'Kho học liệu', exact: true }).click();
    const createSelect = page.getByRole('combobox', { name: 'Soạn mục mới' });
    await createSelect.selectOption('media');
    const uploadTabBtn = page.getByRole('button', { name: 'Tải lên', exact: true });
    await uploadTabBtn.click();
    const fileInput = page.getByLabel('Tệp ảnh');
    await fileInput.setInputFiles({ name: 'ba.png', mimeType: 'image/png', buffer: png() });
    await page.getByLabel('Mô tả ảnh tiếng Việt').fill('Hình minh họa tiếng bà');
    await page.getByLabel('Mô tả ảnh tiếng Anh').fill('Illustration for grandmother');
    const saveMediaBtn = page.getByRole('button', { name: 'Lưu tranh', exact: true });
    await expect(saveMediaBtn).toBeEnabled();

    await captureStep(page, 'hd-2-1-tai-tranh', [
      { locator: createSelect, number: 1, side: 'right' },
      { locator: uploadTabBtn, number: 2, side: 'top-right' },
      { locator: fileInput, number: 3, side: 'right' },
      { locator: saveMediaBtn, number: 4, side: 'right' },
    ]);

    const uploadMediaRes = page.waitForResponse((res) => res.url().endsWith('/media/upload'));
    await saveMediaBtn.click();
    const uploadRes = await uploadMediaRes;
    expect(uploadRes.status()).toBe(200);
    const imageId = ((await uploadRes.json()) as { current: { id: string } }).current.id;
    await expect(detailPanel.getByText('Đã duyệt', { exact: true })).toBeVisible();

    await createSelect.selectOption('syllable');
    const syllableVi = page.getByLabel('Tiếng Việt', { exact: true });
    const syllableEn = page.getByLabel('Tiếng Anh', { exact: true });
    const syllableText = 'bà';
    await syllableVi.fill(syllableText);
    await syllableEn.fill('grandmother');
    const onsetSearch = page.getByRole('searchbox', { name: /^Tìm âm đầu$/i });
    const rimeSearch = page.getByRole('searchbox', { name: /^Tìm vần$/i });
    const imageSearch = page.getByRole('searchbox', { name: /^Tìm tranh$/i });
    const pickRef = async (box: Locator, id: string) => {
      await box.fill(id);
      await page.locator('.content-results').getByText(id, { exact: true }).click();
    };
    await pickRef(onsetSearch, 'l2');
    await pickRef(rimeSearch, 'l1');
    const toneSelect = page.getByLabel('Thanh điệu', { exact: true });
    await toneSelect.selectOption('huyen');
    await pickRef(imageSearch, imageId);

    await captureStep(page, 'hd-2-2-dien-tieng-mau', [
      { locator: syllableVi, number: 1, side: 'top-right' },
      { locator: onsetSearch, number: 2, side: 'top-right' },
      { locator: rimeSearch, number: 3, side: 'top-right' },
      { locator: toneSelect, number: 4, side: 'top-right' },
    ]);

    const createDraftBtn = detailPanel.getByRole('button', { name: 'Tạo bản nháp', exact: true });
    await expect(createDraftBtn).toBeEnabled();
    await captureStep(page, 'hd-2-3-gan-tranh-luu', [
      { locator: imageSearch, number: 1, side: 'top-right' },
      { locator: createDraftBtn, number: 2, side: 'right' },
    ]);

    const saveSyllableRes = page.waitForResponse(
      (res) => res.url().endsWith('/content/items') && res.request().method() === 'POST',
    );
    await createDraftBtn.click();
    expect((await saveSyllableRes).status()).toBe(200);

    // =========================================================================
    // Việc 3: Bấm "Tạo âm thanh" và duyệt (đủ 3 miền Bắc / Trung / Nam như tao-am-thanh.spec.ts).
    // =========================================================================
    const audio = page.locator('fieldset.audio-panel');
    await expect(audio).toBeVisible({ timeout: 15_000 });
    await audio.scrollIntoViewIfNeeded();

    for (const region of REGIONS) {
      const dialectSelect = audio.locator('select');
      if ((await dialectSelect.inputValue()) !== region) {
        const listLoaded = waitForAudioList(page, syllableText, region);
        await dialectSelect.selectOption(region);
        await listLoaded;
      } else {
        await expect(audio.locator('.content-inline-empty, ul.content-order').first()).toBeVisible({ timeout: 15_000 });
      }

      const synthBtn = audio.getByRole('button', { name: 'Tạo âm thanh', exact: true });
      if (region === 'north') {
        await captureStep(page, 'hd-3-1-tao-am-thanh', [
          { locator: dialectSelect, number: 1, side: 'right' },
          { locator: synthBtn, number: 2, side: 'right' },
        ]);
      }

      const synthResPromise = page.waitForResponse(
        (res) => res.url() === `${GW}/admin/v1/content/audio/synthesize` && res.request().method() === 'POST',
        { timeout: 180_000 },
      );
      const listRefreshPromise = waitForAudioList(page, syllableText, region).catch(() => undefined);
      await synthBtn.click();
      const synthRes = await synthResPromise;
      expect(synthRes.status(), `Tạo âm thanh “${syllableText}” (${region})`).toBe(201);
      const synth = (await synthRes.json()) as { id: string; key: string; dialect: string; status: string };
      expect(synth.dialect).toBe(region);
      expect(synth.status).toBe('in_review');
      expect(synth.key).toMatch(/^[a-f0-9]{64}$/);
      await listRefreshPromise;
      await expect(audio.getByText(/Đã tạo âm thanh/)).toBeVisible({ timeout: 15_000 });

      await assertPlayableAudio(audio, synth.key, wavs, `${syllableText} (${region})`);

      const approveAudioBtn = audio.getByRole('button', { name: 'Duyệt', exact: true });
      if (region === 'north') {
        await captureStep(page, 'hd-3-2-nghe-va-duyet', [
          { locator: audio.locator('audio').first(), number: 1, side: 'right' },
          { locator: approveAudioBtn, number: 2, side: 'right' },
        ]);
      }

      const approvePromise = page.waitForResponse(
        (res) => res.url() === `${GW}/admin/v1/content/audio/${synth.id}/approve` && res.request().method() === 'POST',
        { timeout: 15_000 },
      );
      await approveAudioBtn.click();
      expect((await approvePromise).status()).toBe(200);
      const approvedBadge = audio.getByText('Đã duyệt', { exact: true });
      await expect(approvedBadge).toBeVisible({ timeout: 15_000 });

      if (region === 'north') {
        await captureStep(page, 'hd-3-3-da-duyet-am-thanh', [
          { locator: approvedBadge, number: 1, side: 'right' },
        ]);
      }
    }

    // =========================================================================
    // Việc 4: Vẽ nét tô mới, gửi duyệt và duyệt, chọn vào bài tô và xem trước.
    // =========================================================================
    await createSelect.selectOption('letter');
    await page.getByLabel('Mặt chữ', { exact: true }).fill('f');
    await page.getByLabel('Nhóm chữ', { exact: true }).selectOption('consonant');
    await page.getByLabel('Cách đọc', { exact: true }).fill('ép');
    const grid = page.getByRole('img', { name: 'Lưới vẽ nét mẫu' });
    await grid.scrollIntoViewIfNeeded();
    const box = (await grid.boundingBox())!;
    const draw = async ([start, ...points]: [number, number][]) => {
      await page.mouse.move(box.x + box.width * start[0], box.y + box.height * start[1]);
      await page.mouse.down();
      for (const [x, y] of points) {
        await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 5 });
      }
      await page.mouse.up();
    };
    await draw([[0.62, 0.29], [0.53, 0.265], [0.45, 0.275], [0.41, 0.31], [0.40, 0.625]]);
    await draw([[0.27, 0.43], [0.6, 0.43]]);
    await expect(grid.locator('path')).toHaveCount(2);

    await captureStep(page, 'hd-4-1-ve-net-mau', [
      { locator: grid, number: 1, side: 'left' },
      { locator: page.getByRole('button', { name: 'Bỏ nét cuối', exact: true }), number: 2, side: 'bottom-left' },
      { locator: page.getByRole('button', { name: 'Xóa nét mẫu', exact: true }), number: 3, side: 'bottom-right' },
    ]);

    const saveLetterRes = page.waitForResponse(
      (res) => res.url().endsWith('/content/items') && res.request().method() === 'POST',
    );
    await detailPanel.getByRole('button', { name: 'Tạo bản nháp', exact: true }).click();
    const letterRes = await saveLetterRes;
    expect(letterRes.status()).toBe(200);
    const letterEntry = ((await letterRes.json()) as { current: { id: string; doc: { traceGuide: { strokes: string[] } } } }).current;
    expect(letterEntry.doc.traceGuide.strokes).toHaveLength(2);

    const submitLetterBtn = detailPanel.locator('.content-editor').getByRole('button', { name: 'Gửi duyệt', exact: true });
    await expect(submitLetterBtn).toBeVisible();
    await captureStep(page, 'hd-4-2-gui-duyet-net-mau', [
      { locator: submitLetterBtn, number: 1, side: 'right' },
    ]);

    const submitPromise = page.waitForResponse(
      (res) => res.url().endsWith(`/content/items/${letterEntry.id}/submit`) && res.request().method() === 'POST',
    );
    await submitLetterBtn.click();
    expect((await submitPromise).status()).toBe(200);
    const approveLetterBtn = detailPanel.locator('.content-editor').getByRole('button', { name: 'Duyệt', exact: true });
    const approveLetterPromise = page.waitForResponse(
      (res) => res.url().endsWith(`/content/items/${letterEntry.id}/approve`) && res.request().method() === 'POST',
    );
    await approveLetterBtn.click();
    expect((await approveLetterPromise).status()).toBe(200);
    await expect(detailPanel.getByText('Đã duyệt.', { exact: true })).toBeVisible();

    // Mở chương Nguyên âm, tạo một bài mới chưa từng phát hành để gắn nét tô mới (cũng dùng cho Việc 5: xóa hẳn bài).
    await subNav.getByRole('button', { name: 'Lộ trình', exact: true }).click();
    await unitVowel.click();
    await page.getByRole('button', { name: 'Thêm bài học', exact: true }).click();
    const tempLessonTitle = 'Bài thử tô nét f';
    await lesson.getByLabel('Tiêu đề tiếng Việt').fill(tempLessonTitle);
    await lesson.getByLabel('Tiêu đề tiếng Anh').fill('Trace practice f');
    await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('trace');
    const glyphSelect = lesson.getByRole('combobox', { name: 'Chữ hoặc dấu cần tô' });
    await expect(glyphSelect.locator(`option[value="${letterEntry.id}"]`)).toBeAttached({ timeout: 15_000 });
    await glyphSelect.selectOption(letterEntry.id);
    const addTraceBtn = lesson.getByRole('button', { name: 'Thêm bài tập', exact: true });

    await captureStep(page, 'hd-4-3-chon-vao-bai-to', [
      { locator: lesson.getByRole('combobox', { name: 'Chọn dạng bài' }), number: 1, side: 'top-right' },
      { locator: glyphSelect, number: 2, side: 'top-right' },
      { locator: addTraceBtn, number: 3, side: 'right' },
    ]);

    await addTraceBtn.click();
    await expect(lesson.locator('.content-order-row')).toHaveCount(1);

    const saveTempLesson = page.waitForResponse(
      (res) => res.url() === `${GW}/admin/v1/content/items/u0a` && res.request().method() === 'PUT',
    );
    await detailPanel.getByRole('button', { name: 'Lưu', exact: true }).click();
    const savedUnit2 = (await (await saveTempLesson).json()) as { current: { doc: { lessons: Array<{ id: string; title: string }> } } };
    const tempLesson = savedUnit2.current.doc.lessons.find((item) => item.title === tempLessonTitle);
    expect(tempLesson).toBeTruthy();

    await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
    const traceBoard = preview.getByLabel('Khung tô f, nét 1 trên 2');
    await expect(traceBoard).toBeVisible({ timeout: 20_000 });
    const traceCheck = await checkTraceCss(traceBoard);
    expect(traceCheck.ok, traceCheck.reason).toBe(true);

    await captureStep(page, 'hd-4-4-xem-truoc-bai-to', [
      { locator: traceBoard, number: 1, side: 'left' },
      { locator: preview.getByRole('button', { name: 'Đóng xem trước' }), number: 2, side: 'left' },
    ], false);

    await preview.getByRole('button', { name: 'Đóng xem trước' }).click();
    await expect(preview).toHaveCount(0);

    // =========================================================================
    // Việc 5: Xóa hẳn bài chưa phát hành, xóa hẳn mục chưa phát hành,
    //         và mở màn phát hành (chỉ chụp, KHÔNG bấm phát hành).
    // =========================================================================
    const deleteLessonBtn = lesson.getByRole('button', { name: 'Xóa hẳn bài', exact: true });
    await expect(deleteLessonBtn).toBeVisible();
    await captureStep(page, 'hd-5-1-xoa-han-bai', [
      { locator: deleteLessonBtn, number: 1, side: 'right' },
    ]);

    await deleteLessonBtn.click();
    const confirmDeleteLessonDialog = page.getByRole('dialog');
    const confirmDeleteLessonBtn = confirmDeleteLessonDialog.getByRole('button', { name: 'Xác nhận xóa hẳn', exact: true });
    await expect(confirmDeleteLessonBtn).toBeVisible();
    await captureStep(page, 'hd-5-2-xac-nhan-xoa-bai', [
      { locator: confirmDeleteLessonBtn, number: 1, side: 'top-right' },
      { locator: confirmDeleteLessonDialog.getByRole('button', { name: 'Hủy', exact: true }), number: 2, side: 'top-left' },
    ], false);

    const deletedLessonRes = page.waitForResponse(
      (res) => res.url() === `${GW}/admin/v1/content/items/u0a/lessons/${tempLesson!.id}` && res.request().method() === 'DELETE',
    );
    await confirmDeleteLessonBtn.click();
    expect(await (await deletedLessonRes).json()).toEqual({ removed: true });
    await expect(page.getByText('Đã xóa hẳn bài chưa phát hành.')).toBeVisible();

    // Tạo một từ tạm chưa phát hành rồi xóa hẳn khỏi kho học liệu.
    await subNav.getByRole('button', { name: 'Kho học liệu', exact: true }).click();
    await createSelect.selectOption('word');
    await page.getByLabel('Tiếng Việt', { exact: true }).fill('từ tạm để xóa');
    await page.getByLabel('Tiếng Anh', { exact: true }).fill('temporary word');
    const saveTempWord = page.waitForResponse(
      (res) => res.url().endsWith('/content/items') && res.request().method() === 'POST',
    );
    await detailPanel.getByRole('button', { name: 'Tạo bản nháp', exact: true }).click();
    expect((await saveTempWord).status()).toBe(200);

    const removeItemBtn = detailPanel.getByRole('button', { name: 'Xóa hoặc ngừng dùng', exact: true });
    await expect(removeItemBtn).toBeVisible();
    await captureStep(page, 'hd-5-3-xoa-han-muc', [
      { locator: removeItemBtn, number: 1, side: 'right' },
    ]);

    await removeItemBtn.click();
    const confirmRemoveDialog = page.getByRole('dialog');
    const confirmRemoveBtn = confirmRemoveDialog.getByRole('button', { name: 'Xác nhận xóa hoặc ngừng dùng', exact: true });
    await expect(confirmRemoveBtn).toBeVisible();
    await captureStep(page, 'hd-5-4-xac-nhan-xoa-muc', [
      { locator: confirmRemoveBtn, number: 1, side: 'top-right' },
      { locator: confirmRemoveDialog.getByRole('button', { name: 'Hủy', exact: true }), number: 2, side: 'top-left' },
    ], false);

    const removedWordRes = page.waitForResponse((res) => /\/items\/w\d+\/deprecate$/.test(res.url()));
    await confirmRemoveBtn.click();
    expect(await (await removedWordRes).json()).toEqual({ removed: true });
    await expect(page.getByText('Đã xóa mục chưa phát hành khỏi kho.')).toBeVisible();

    // Mở màn phát hành (CHỈ CHỤP, KHÔNG bấm "Phát hành ngay").
    await openNav(page, 'Bài học', 'Phát hành');
    const changesHeading = page.getByRole('heading', { name: 'Thay đổi sắp phát hành' });
    const historyHeading = page.getByRole('heading', { name: 'Lịch sử phát hành' });
    const publishBtn = page.getByRole('button', { name: 'Phát hành ngay', exact: true });
    await expect(changesHeading).toBeVisible();
    await expect(historyHeading).toBeVisible();
    await expect(publishBtn).toBeVisible();
    await expect(page.getByText('Đang tải…')).toHaveCount(0);

    await captureStep(page, 'hd-5-5-man-phat-hanh', [
      { locator: changesHeading, number: 1, side: 'top-right' },
      { locator: publishBtn, number: 2, side: 'right' },
      { locator: historyHeading, number: 3, side: 'top-right' },
    ], false);

    expect(publishCalls).toEqual([]);
  });
});
