import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { assembleIntroWord, solveFirstIntroLesson, traceIntroLetter, turnOffSpeaking, VI } from './lesson-helpers';
import { openChapters, openMore } from './path-sheets';

test.use({ storageState: { cookies: [], origins: [] } });

test('khách mới thấy Nguyên âm đầu danh sách chương và học hết bài a và o', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('dialog', { name: 'Chào bạn mới!' })
    .getByRole('button', { name: 'Học thử, chưa cần tài khoản' }).click();
  await page.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
  const chapters = await openChapters(page);
  await expect(chapters.getByRole('listitem').first().getByRole('button')).toContainText('Nguyên âm');
  await expect(chapters.getByRole('listitem').nth(1)).toContainText('Dấu thanh');
  await expect(chapters.getByRole('listitem').nth(2)).toContainText('Phụ âm');
  await page.keyboard.press('Escape');
  const start = page.getByRole('link', { name: 'Bắt đầu bài đầu tiên' });
  await expect(start).toHaveAttribute('href', '/bai-hoc/u0al1');
  await start.click();
  await page.locator('dialog[data-tour-id="bai-hoc"]').getByRole('button', { name: 'Bỏ qua' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'a và o' })).toBeVisible();
  await solveFirstIntroLesson(page);
  await expect(page.getByText('Đúng ngay lần đầu: 100%')).toBeVisible();
});

async function choose(page: Page, answer: string) {
  const option = page.getByRole('group', { name: 'Lựa chọn' }).getByRole('button', { name: answer, exact: true });
  await option.click();
  await expect(option).toHaveAttribute('data-result', 'right');
  await page.getByRole('button', { name: 'Tiếp →', exact: true }).click();
}

const cards = [['a', 'cá', 'Con cá', 'm2'], ['o', 'bò', 'Con bò', 'm1']] as const;
const pictureBytes = (id: string) => readFile(new URL(`../../../tools/media/source/${id}.webp`, import.meta.url));
const digest = (body: Buffer) => createHash('sha256').update(body).digest('hex');

// CI không có gói dựng sẵn: chỉ giả lập đường dẫn tranh bằng hai tệp gốc, không tạo âm thanh thay thế.
async function serveDraftPictures(page: Page) {
  const items: Record<string, string> = {};
  for (const [, , , id] of cards) {
    const body = await pictureBytes(id);
    const file = `${digest(body)}.webp`;
    items[id] = file;
    await page.route(`**/media/${file}`, (route) => route.fulfill({ contentType: 'image/webp', body }));
  }
  await page.route('**/media/packs/u0a.json', (route) => route.fulfill({ json: { items } }));
}

async function checkPicture(image: Locator, id: string) {
  await expect(image).toBeVisible();
  const expected = digest(await pictureBytes(id));
  const actual = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const bytes = await (await fetch(img.currentSrc)).arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  });
  expect(actual, id).toBe(expected);
}

// Khóa TTS có thể là mã của câu và giọng đọc, không nhất thiết là mã nội dung WAV.
async function clipDigests(audioDir: string) {
  const manifest = await readFile(join(audioDir, 'packs', 'u0a-north.json'), 'utf8');
  const { items } = JSON.parse(manifest) as { items: Record<string, string> };
  const clips = new Map<string, string>();
  for (const [vowel, word] of cards) {
    for (const text of [vowel, word]) {
      expect(items[text], text).toMatch(/^[0-9a-f]{64}$/);
      clips.set(text, digest(await readFile(join(audioDir, `${items[text]}.wav`))));
    }
  }
  expect(new Set(clips.values()).size).toBe(4);
  return clips;
}

// Chỉ ghi nhận tệp phát tới cuối. Đối chiếu cả blob từ Cache Storage với đúng WAV của từ đang học.
async function observePlayback(page: Page) {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement && /^(blob:|https?:.*\/audio\/)/.test(this.src)) {
        const hash = fetch(this.src).then((r) => r.arrayBuffer())
          .then((bytes) => crypto.subtle.digest('SHA-256', bytes))
          .then((bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join(''))
          .catch(() => 'unavailable');
        this.addEventListener('ended', async () => {
          document.documentElement.dataset.introPlayed = await hash;
        }, { once: true });
      }
      return play.call(this);
    };
  });
}

async function playDraftIntro(page: Page, audioDir?: string) {
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  const clips = audioDir ? await clipDigests(audioDir) : undefined;
  if (clips) await observePlayback(page);
  await page.addInitScript(() => {
    localStorage.setItem('becutit.draftDialogues', '1');
    if (!localStorage.getItem('becutit.device')) {
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { theme: 'light', seenBubbleIntro: true, reducedMotion: true } }));
    }
  });

  // Giữ nguồn đi kèm app để kiểm riêng luồng lưu sẵn và mở lại ngoại tuyến.
  await page.route('**/v1/content/manifest', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await page.getByRole('dialog', { name: 'Chào bạn mới!' }).getByRole('button', { name: 'Học thử, chưa cần tài khoản' }).click();
  await page.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Hồ sơ' }).click();
  await page.goto('/');
  await (await openMore(page)).getByRole('link', { name: 'Làm quen & xếp lớp', exact: true }).click();
  await expect(page).toHaveURL(/\/bat-dau$/);
  for (const option of ['Du lịch Việt Nam', 'English', audioDir ? 'Miền Bắc' : 'Miền Nam']) {
    await page.getByText(option, { exact: true }).click();
    await page.getByRole('button', { name: 'Tiếp →', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Đúng, tôi mới bắt đầu' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('heading', { name: 'Lộ trình A1', exact: true })).toBeVisible();
  const path = page.getByRole('region', { name: 'Lộ trình A1' });
  await expect(path.locator('a[aria-current="step"]')).toHaveAttribute('href', '/bai-hoc/u0al1');
  await expect(path.getByText('CHẶNG 01 · 8 CÂU')).toBeVisible();
  const chapters = await openChapters(page);
  await expect(chapters.locator('button[aria-current="true"]')).toContainText('Nguyên âm');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /Bắt đầu bài đầu tiên|Học tiếp/ }).click();
  await expect(page).toHaveURL(/\/bai-hoc\/u0al1$/);
  await page.locator('dialog[data-tour-id="bai-hoc"]').getByRole('button', { name: 'Bỏ qua' }).click();

  async function listen(text: string) {
    const button = page.getByRole('button', { name: 'Nghe', exact: true });
    await expect(button).toBeVisible();
    if (!clips) return;
    await page.locator('html').evaluate((el) => el.removeAttribute('data-intro-played'));
    await button.click();
    await expect(page.locator('html'), text).toHaveAttribute('data-intro-played', clips.get(text)!);
  }

  async function completeRound(firstRun: boolean) {
    for (const [vowel, word, picture, id] of cards) {
      const glyph = page.getByRole('heading', { name: vowel, exact: true });
      await expect(glyph).toBeVisible();
      if (firstRun) {
        const scene = page.locator('.teach-scene').filter({ has: glyph });
        await expect(scene.locator('.person')).toHaveCount(0);
        const inset = await glyph.evaluate((heading) =>
          heading.getBoundingClientRect().left - heading.closest('.teach-scene')!.getBoundingClientRect().left);
        expect(inset).toBeGreaterThanOrEqual(16);
      }
      await listen(vowel);
      await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
      if (firstRun && vowel === 'a') {
        const choices = page.getByRole('group', { name: 'Lựa chọn' });
        await choices.getByRole('button', { name: 'o', exact: true }).click();
        await expect(page.getByRole('status').filter({ hasText: 'Đáp án: “a”' })).toBeVisible();
        await page.getByRole('button', { name: 'Tiếp →', exact: true }).click();
      } else await choose(page, vowel);
      await traceIntroLetter(page, vowel);
      await checkPicture(page.getByRole('img', { name: picture, exact: true }), id);
      if (firstRun && vowel === 'a') {
        const { violations } = await new AxeBuilder({ page }).include('main').analyze();
        expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
      }
      await listen(word);
      await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Hình này là gì?' })).toBeVisible();
      // Ảnh câu hỏi cố ý để trống alt, không đọc đáp án trước khi người học chọn.
      await checkPicture(page.locator('main img.teach-pic'), id);
      await choose(page, word);
      // Bấm “không nói được” một lần: câu nói còn lại tự để dành; vòng sau Bài nói đã tắt nên không hiện.
      if (firstRun && vowel === 'a') await page.getByRole('button', { name: /Không nói được lúc này/ }).click();
      await assembleIntroWord(page, vowel, word);
    }
  }

  await completeRound(true);
  // Sai lần đầu: câu a trở lại cuối phiên. Câu nói bỏ qua không bị trừ điểm.
  await expect(page.getByRole('heading', { name: 'Nghe và chọn', exact: true })).toBeVisible();
  await choose(page, 'a');
  // Hai câu nói để dành: tắt Bài nói trong Cài đặt học rồi quay lại thì bài tự xong, không tính sai.
  await expect(page.getByRole('heading', { level: 1, name: VI.pending })).toHaveText('Còn 2 câu nói chưa làm');
  await turnOffSpeaking(page, VI);
  await expect(page.getByRole('heading', { name: /^Xong bài/ })).toBeVisible();
  await expect(page.getByText('Đúng ngay lần đầu: 83%')).toBeVisible();
  await page.getByRole('link', { name: 'Về lộ trình' }).click();
  const completed = page.getByRole('link', { name: /a và o.*Đã xong/ });
  await expect(completed).toBeVisible();
  const current = path.locator('a[aria-current="step"]');
  await expect(current).toHaveAttribute('href', '/bai-hoc/u0al2');
  await expect(path.getByText('CHẶNG 02 · 2 CÂU')).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.context().setOffline(true);
  await page.reload();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(completed).toBeVisible();
  await expect(current).toHaveAttribute('href', '/bai-hoc/u0al2');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  if (audioDir) {
    // Mất mạng và tải lại: không dùng được đường dẫn mạng, cả tranh và 4 âm phải còn trong cache.
    await completed.click();
    await completeRound(false);
    await expect(page.getByText('Đúng ngay lần đầu: 100%')).toBeVisible();
  }
}

test('nháp a và o: khách mới, hai tranh, giữ tiến độ sau tải lại (không kiểm âm thanh)', async ({ page }) => {
  await serveDraftPictures(page);
  await playDraftIntro(page);
});

test('nháp a và o: Gateway có đủ tranh, phát đủ a, cá, o, bò cả khi mất mạng', async ({ page }) => {
  test.skip(!process.env.MEDIA_DIR || !process.env.E2E_INTRO_AUDIO_DIR, 'cần dựng gói tranh và âm thanh u0a trước');
  await playDraftIntro(page, process.env.E2E_INTRO_AUDIO_DIR);
});
