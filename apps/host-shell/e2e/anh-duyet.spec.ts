import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Ảnh để chủ dự án duyệt thay đổi giao diện trước khi gộp. Chỉ chạy khi đặt E2E_SHOTS=<thư mục> (CI đặt ở pixel-7).
 * E2E_SHOT_PATHS: các đường dẫn cách nhau bởi dấu phẩy; bỏ trống thì chụp các màn chính.
 * Ảnh không so với mốc nào: chỉ để người xem.
 */
const SHOTS = process.env.E2E_SHOTS;
const PATHS = (process.env.E2E_SHOT_PATHS || '/,/luyen-tap-chung,/xung-ho,/on-tap,/ho-so')
  .split(',')
  .map((p) => p.trim())
  .filter((p) => p.startsWith('/'));

test('ảnh các màn để duyệt giao diện', async ({ page }, info) => {
  test.skip(!SHOTS || info.project.name !== 'pixel-7', 'chỉ chụp khi đặt E2E_SHOTS, ở pixel-7');
  test.setTimeout(30_000 + PATHS.length * 15_000);
  mkdirSync(SHOTS!, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
  });
  for (const [i, path] of PATHS.entries()) {
    await page.goto(path);
    await expect(page.locator('main h1').first(), `${path} phải hiện tiêu đề`).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const name = `${String(i + 1).padStart(2, '0')}-${path === '/' ? 'hoc' : path.slice(1).replace(/[^a-z0-9-]+/g, '-')}`;
    await page.screenshot({ path: join(SHOTS!, `${name}.png`), fullPage: true, animations: 'disabled' });
  }
});

/** Trả lời một câu bất kỳ (chọn đầu tiên / ghép theo thứ tự / bỏ qua câu nói). Trả về false nếu không còn câu. */
async function answerOne(page: Page, opts: { skipListen?: boolean } = {}) {
  const section = page.locator('section[aria-labelledby="ct-ex-q"]');
  if (!(await section.isVisible())) return false;
  await expect(section.locator('[aria-busy="true"]')).toHaveCount(0);
  const teach = section.getByRole('button', { name: 'Tiếp tục', exact: true });
  if (await teach.isVisible()) {
    await teach.click();
    return true;
  }
  const listen = section.getByRole('button', { name: /Không nghe được lúc này/ });
  if (opts.skipListen && (await listen.isVisible())) {
    await listen.click();
    return true;
  }
  const speak = section.getByRole('button', { name: /Không nói được lúc này/ });
  if (await speak.isVisible()) {
    await speak.click();
    return true;
  }
  const story = section.getByRole('button', { name: 'Trả lời câu hỏi →', exact: true });
  if (await story.isVisible()) {
    await story.click();
    return true;
  }
  const bank = section.getByRole('group', { name: 'Các từ để ghép' });
  if (await bank.isVisible()) {
    const n = await bank.getByRole('button').count();
    for (let i = 0; i < n; i++) await bank.getByRole('button').nth(i).click();
    await section.getByRole('button', { name: 'Kiểm tra' }).click();
  } else {
    await section.getByRole('group', { name: 'Lựa chọn' }).getByRole('button').first().click();
  }
  await section.getByRole('button', { name: 'Tiếp →' }).click();
  return true;
}

async function shot(page: Page, name: string, fullPage = true) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS!, `${name}.png`), fullPage, animations: 'disabled' });
}

test('ảnh bài học: bỏ qua câu nghe, thoát giữa bài rồi vào lại', async ({ page }, info) => {
  test.skip(!SHOTS || info.project.name !== 'pixel-7', 'chỉ chụp khi đặt E2E_SHOTS, ở pixel-7');
  test.setTimeout(120_000);
  mkdirSync(SHOTS!, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
  });
  const lesson = process.env.E2E_SHOT_LESSON || 'u1l2';
  await page.goto(`/bai-hoc/${lesson}`);
  const listen = page.getByRole('button', { name: /Không nghe được lúc này/ });
  const end = page.getByRole('heading', { level: 1, name: /^Xong bài|^Còn \d+ câu/ });
  const section = page.locator('section[aria-labelledby="ct-ex-q"]');
  // đi tới câu nghe đầu tiên
  for (let i = 0; i < 30; i++) {
    await expect(section.or(end)).toBeVisible();
    await expect(section.locator('[aria-busy="true"]')).toHaveCount(0);
    if ((await listen.isVisible()) || (await end.isVisible())) break;
    await answerOne(page);
  }
  await expect(listen, 'bài phải có câu nghe').toBeVisible();
  await shot(page, 'bai-1-cau-nghe');
  await listen.click();
  for (let i = 0; i < 40 && !(await end.isVisible()); i++) {
    await expect(end.or(section)).toBeVisible();
    if (!(await end.isVisible())) await answerOne(page);
  }
  await expect(end).toBeVisible();
  await shot(page, 'bai-2-cuoi-bai-sau-khi-bo-qua');
  const resume = page.getByRole('button', { name: 'Làm nốt ngay' });
  if (await resume.isVisible()) {
    await resume.click();
    await expect(section).toBeVisible();
    await shot(page, 'bai-3-lam-not-cau-nghe');
  }

  // thoát giữa bài: làm 3 bước ở bài khác rồi tải lại trang
  const other = process.env.E2E_SHOT_LESSON_2 || 'u1l3';
  await page.goto(`/bai-hoc/${other}`);
  for (let i = 0; i < 3; i++) {
    await expect(section).toBeVisible();
    await answerOne(page);
  }
  await shot(page, 'bai-4-dang-lam-truoc-khi-thoat');
  await page.reload();
  await expect(section).toBeVisible();
  await shot(page, 'bai-5-vao-lai-sau-khi-tai-lai');

  // Lộ trình khi bài đầu tiên đang làm dở, và trang Cài đặt học (bật/tắt Bài nghe, Bài nói)
  await page.goto('/bai-hoc/u0al1');
  for (let i = 0; i < 2; i++) {
    await expect(section).toBeVisible();
    await answerOne(page);
  }
  await page.goto('/');
  await expect(page.locator('#current-mission')).toBeVisible();
  await page.locator('#current-mission').scrollIntoViewIfNeeded();
  await shot(page, 'bai-6-lo-trinh-bai-dang-do');
  await page.goto('/cai-dat/hoc');
  await expect(page.locator('main h1').first()).toBeVisible();
  // Trang cuộn trong khung riêng: cuộn tới khối Bài nghe/Bài nói rồi chụp đúng màn đang thấy
  await page.getByRole('switch', { name: 'Bài nói' }).scrollIntoViewIfNeeded();
  await shot(page, 'bai-7-cai-dat-hoc', false);
});

test('ảnh Phương ngữ: trước và sau khi bấm nghe một từ', async ({ page }, info) => {
  test.skip(!SHOTS || info.project.name !== 'pixel-7', 'chỉ chụp khi đặt E2E_SHOTS, ở pixel-7');
  mkdirSync(SHOTS!, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/phuong-ngu');
  await page.getByRole('searchbox').fill('heo');
  const listen = page.getByRole('listitem').filter({ hasText: 'Con lợn' }).getByRole('button', { name: /^Nam heo/ });
  await expect(listen).toBeVisible();
  await shot(page, 'phuong-ngu-1');
  await listen.click();
  await page.waitForTimeout(2_000);
  await shot(page, 'phuong-ngu-2-da-bam-nghe');
});
