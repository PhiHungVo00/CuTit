import { expect, test, type Page } from '@playwright/test';
import { EN, VI, finishUnit1Dialogue, skipIntroForRegularPath, solveFirstIntroLesson, solveLesson, type Strings } from './lesson-helpers';
import { openBadges, openChapters, openMore } from './path-sheets';

/** GĐ1 — Lộ trình học. Chạy cả trên Pixel 7 và màn 320 px (project android-nho-320). */

async function assertMobileLayout(page: Page) {
  // Đọc vùng chạm thật sau hiệu ứng chuyển panel hữu hạn: lúc dịch theo
  // trục dọc, Chrome có thể tạm đo đúng 44 px thành 43.99994 px.
  await page.evaluate(async () => {
    const panelMotion = [...document.querySelectorAll('.cu .panel')]
      .flatMap((panel) => panel.getAnimations())
      .filter((animation) => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.allSettled(panelMotion.map((animation) => animation.finished));
  });
  const info = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    small: [...document.querySelectorAll('main button, main a, main input')]
      .filter((el) => {
        const target = el instanceof HTMLInputElement && /checkbox|radio/.test(el.type) ? (el.closest('label') ?? el) : el;
        const r = target.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.height < 44;
      })
      .map((el) => (el.textContent || el.tagName).trim().slice(0, 30))
  }));
  expect(info.scrollW, 'không được tràn ngang').toBeLessThanOrEqual(info.clientW);
  expect(info.small, 'vùng chạm < 44px').toEqual([]);
}

for (const hash of ['#ct-week-sum', '#ct-goal', '#ct-reminder']) {
  test(`liên kết ${hash} mở thẳng bảng và Esc trả focus về Thêm`, async ({ page }) => {
    await page.goto('/' + hash);
    const dialog = page.getByRole('dialog', { name: 'Huy hiệu & nhắc học' });
    if (hash === '#ct-week-sum') {
      await expect(dialog.locator(hash)).toBeVisible();
    } else {
      // Chrome không có nhắc học cục bộ. Cả hai liên kết mở sẵn phần mục tiêu trên web.
      await expect(dialog.locator('#ct-goal fieldset')).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: 'Thêm', exact: true })).toBeFocused();
  });
}

async function assertTouchBoxes(page: Page, selector: string, count: number) {
  // Đo chính nút/liên kết sau khi bố cục ổn định, không tính cả thẻ bao quanh.
  await expect.poll(() => page.locator(selector).evaluateAll((items) =>
    items.map((item) => {
      const { width, height } = item.getBoundingClientRect();
      return width >= 44 && height >= 44;
    })
  )).toEqual(Array(count).fill(true));
}

const readStat = async (page: Page, id: string) => Number(((await page.getByTestId(id).textContent()) ?? '').replace(/\D/g, ''));

test.describe('GĐ1 Lộ trình', () => {
  test('người mới: mở app → “Học tiếp” → xong bài đầu tiên < 60 giây, không cần đăng ký', async ({ page }) => {
    const t0 = Date.now();
    await page.goto('/');
    const firstLesson = page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ });
    const path = page.getByRole('region', { name: 'Lộ trình A1' });
    await expect(firstLesson).toHaveAttribute('href', '/bai-hoc/u0al1');
    await expect(path.locator('a[aria-current="step"]')).toHaveAttribute('href', '/bai-hoc/u0al1');
    await firstLesson.click();
    await expect(page).toHaveURL(/\/bai-hoc\/u0al1$/);
    await assertTouchBoxes(page, '.lesson-paper .q-top button', 1);
    await solveFirstIntroLesson(page);
    const ms = Date.now() - t0;
    console.log(`  Bài đầu tiên xong sau ${ms} ms`);
    expect(ms).toBeLessThan(60_000);
    await expect(page.getByText(/^\+\d+ XP$/)).toBeVisible();
    await expect(page.getByText(/Đúng ngay lần đầu: \d+%/)).toBeVisible();
    await assertMobileLayout(page);
    await page.getByRole('link', { name: 'Về lộ trình' }).click();
    await expect(path.locator('a[aria-current="step"]')).toHaveAttribute('href', '/bai-hoc/u0al2');
  });

  test('bản đồ đủ chặng; học trước là lời hỏi, chương khác mở bằng bàn phím', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, music: false } }));
      localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
        preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: true }
      } }));
    });
    await page.goto('/');
    const current = page.getByRole('region', { name: 'Chào hỏi & xưng hô' });
    const other = page.locator('section[aria-labelledby=ct-u2]');
    const next = current.locator('a[aria-current="step"]');
    await next.scrollIntoViewIfNeeded();
    await expect(next).toBeInViewport();
    await expect(page.getByRole('progressbar', { name: /Hôm nay \d+\/\d+ phút/ })).toBeVisible();
    await expect(current.locator('[data-lesson]')).toHaveCount(5);
    await assertTouchBoxes(page, 'section[aria-labelledby=ct-u1] [data-lesson]', 5);
    await expect(current.getByText('Các chặng khác')).toHaveCount(0);
    await expect(other.locator('[data-lesson]')).toHaveCount(0);

    const locked = current.locator('[data-lesson=u1l3]');
    await locked.click();
    const prompt = page.getByRole('dialog', { name: 'Học trước bài này?' });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('button', { name: 'Để sau' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(locked).toBeFocused();
    await expect(next).toHaveAttribute('href', '/bai-hoc/u1l1');
    await expect(page.getByTestId('xp')).toHaveText('0');

    const picker = current.getByRole('button', { name: /^Chương \d/ });
    await picker.focus();
    await page.keyboard.press('Enter');
    const chapters = page.getByRole('dialog', { name: 'Chương', exact: true });
    await expect(chapters.locator('button[aria-current="true"]')).toContainText('Đang học');
    await expect(chapters.getByRole('listitem')).toHaveCount(10);
    await expect(chapters.getByRole('listitem').nth(1)).toContainText('Dấu thanh');
    await expect(chapters.getByRole('listitem').nth(2)).toContainText('Phụ âm');
    await chapters.getByRole('button', { name: /^Số đếm/ }).click();
    await expect(other.getByRole('button', { name: /^Chương \d/ })).toBeFocused();
    await expect(other.locator('[data-lesson]')).toHaveCount(5);
    await expect(page.locator('.ct-chapters .world')).toHaveCount(1);
    await expect(other.locator('#current-mission')).toHaveCount(0);
    await expect(other.getByRole('link', { name: 'Vượt cấp' })).toHaveAttribute('href', '/kiem-tra/u2');
    const more = await openMore(page);
    await expect(more.getByRole('button', { name: 'Miền khác nói thế nào?' })).toHaveCount(0);
    await expect(more.getByRole('link', { name: 'Tiến độ' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(other.getByRole('button', { name: 'Thêm' })).toBeFocused();
    await assertTouchBoxes(page, '.ct-shortcuts > *, .ct-world-meta a', 4);
    await other.getByRole('button', { name: 'Về bài đang học' }).click();
    await expect(other.locator('[data-lesson]')).toHaveCount(0);
    await expect(next).toHaveAttribute('href', '/bai-hoc/u1l1');
    await locked.click();
    await prompt.getByRole('link', { name: 'Vẫn học' }).click();
    await expect(page).toHaveURL(/\/bai-hoc\/u1l3$/);
  });

  for (const [width, height] of [[320, 640], [390, 844]] as const) {
    for (const [language, picker, title, testOut, progress] of [
      ['vi', /^Chương \d/, 'Phụ âm', 'Vượt cấp', '0 trên 10 chặng đã xong'],
      ['en', /^Chapter \d/, 'Consonants', 'Test out', '0 of 10 stops done']
    ] as const) {
      test(`đầu chương Phụ âm đủ chỗ cho 10 vạch · ${width}px · ${language}`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== (width === 320 ? 'android-nho-320' : 'pixel-7'), 'Mỗi kích thước chỉ kiểm một lần');
        await page.setViewportSize({ width, height });
        await page.addInitScript((uiLanguage) => {
          localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
          localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
            preferences: { uiLanguage }, profile: { onboarded: true, level: 1, skipIntro: true }
          } }));
        }, language);
        await page.goto('/');
        await page.getByRole('button', { name: picker }).click();
        const chapters = page.getByRole('dialog', { name: language === 'vi' ? 'Chương' : 'Chapters', exact: true });
        await chapters.getByRole('button', { name: new RegExp('^' + title) }).click();

        const hud = page.getByRole('region', { name: title, exact: true }).locator('.world-hud');
        await expect(hud.getByRole('heading', { name: title, exact: true })).toBeVisible();
        await expect(hud.getByRole('group', { name: progress })).toBeVisible();
        await expect(hud.locator('.hud-dots i')).toHaveCount(10);
        await expect(hud.getByRole('link', { name: testOut, exact: true })).toHaveAttribute('href', '/kiem-tra/u0c');
        await page.evaluate(() => document.fonts.ready.then(() => true));

        const layout = await hud.evaluate((header) => {
          const frame = header.getBoundingClientRect();
          const rect = (selector: string) => header.querySelector(selector)!.getBoundingClientRect();
          const boxes = [rect('#ct-u0c'), rect('.hud-progress[role="group"]'), rect('.hud-action')];
          const inside = (box: DOMRect, outer: DOMRect) =>
            box.left >= outer.left && box.right <= outer.right && box.top >= outer.top && box.bottom <= outer.bottom;
          const overlaps = (a: DOMRect, b: DOMRect) =>
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

          return {
            insideHeader: boxes.map((box) => inside(box, frame)),
            dotsInsideProgress: [...header.querySelectorAll('.hud-dots i')]
              .every((dot) => inside(dot.getBoundingClientRect(), boxes[1])),
            overlaps: boxes.some((box, i) => boxes.slice(i + 1).some((other) => overlaps(box, other))),
            touchSize: Math.min(boxes[2].width, boxes[2].height)
          };
        });
        expect(layout.insideHeader).toEqual([true, true, true]);
        expect(layout.dotsInsideProgress).toBe(true);
        expect(layout.overlaps).toBe(false);
        expect(layout.touchSize).toBeGreaterThanOrEqual(44);
      });
    }
  }

  test('chương dài: mở Học thấy ngay bài đang học; mở lại từ tab khác cũng vậy', async ({ page }) => {
    await page.addInitScript(() => {
      const at = new Date().toISOString();
      const done = Array.from({ length: 13 }, (_, n) => ['u0el' + (n + 1), { at, best: 1, times: 1 }]);
      localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
      localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
        preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: false }
      } }));
      localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: {
        lessons: Object.fromEntries(done), testedOut: { u0a: at, u0b: at, u0c: at, u0d: at }, dailyGoal: 10
      } }));
    });
    await page.goto('/');
    const next = page.locator('#current-mission a');
    await expect(next).toHaveAttribute('href', '/bai-hoc/u0el14');
    await expect(next).toBeInViewport({ ratio: 1 });
    const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
    await nav.getByRole('link', { name: 'Luyện tập', exact: true }).click();
    await expect(next).toHaveCount(0);
    await nav.getByRole('link', { name: 'Học', exact: true }).click();
    await expect(next).toBeInViewport({ ratio: 1 });
  });

  for (const [width, height] of [[320, 640], [390, 844], [1280, 800]] as const) {
    test(`thẻ Học tiếp thay đúng bài thứ tư; chấm và lối phụ có đủ chỗ ở ${width}px`, async ({ page }, testInfo) => {
      test.skip((testInfo.project.name === 'android-nho-320') !== (width === 320), 'Mỗi kích thước chỉ kiểm một lần');
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => {
        const at = new Date().toISOString();
        localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true } }));
        localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
          preferences: { uiLanguage: 'vi' }, profile: { onboarded: true, level: 1, skipIntro: true }
        } }));
        localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: {
          lessons: Object.fromEntries(['u1l1', 'u1l2', 'u1l3'].map((id) => [id, { at, best: 1, times: 1 }]))
        } }));
      });
      await page.goto('/');
      const chapter = page.getByRole('region', { name: 'Chào hỏi & xưng hô' });
      const stops = chapter.locator('[data-lesson]');
      await expect(stops).toHaveCount(5);
      await expect(stops.nth(3)).toHaveAttribute('aria-current', 'step');
      await expect(stops.nth(3)).toHaveAttribute('href', '/bai-hoc/u1l4');
      expect(await stops.evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.lesson))).toEqual(['u1l1', 'u1l2', 'u1l3', 'u1l4', 'u1l5']);
      await stops.nth(3).scrollIntoViewIfNeeded();
      await expect(stops.nth(3)).toBeInViewport({ ratio: 1 });
      await assertTouchBoxes(page, 'section[aria-labelledby=ct-u1] [data-lesson]', 5);
      const missionSizes = await chapter.locator('.mission > p').evaluateAll((labels) =>
        labels.map((label) => parseFloat(getComputedStyle(label).fontSize)));
      expect(missionSizes).toHaveLength(2);
      expect(Math.min(...missionSizes)).toBeGreaterThanOrEqual(12);
      expect(await chapter.locator('.mission').evaluate((mission) =>
        ['::before', '::after'].map((pseudo) => getComputedStyle(mission, pseudo).content))).toEqual(['none', 'none']);
      expect(await chapter.locator('.hud-dots i').evaluateAll((dots) =>
        new Set(dots.map((dot) => dot.getBoundingClientRect().top)).size)).toBe(1);
      const shortcuts = chapter.locator('.ct-shortcuts');
      await expect(shortcuts.locator(':scope > *')).toHaveCount(2);
      await expect(shortcuts.getByRole('link', { name: 'Ôn tập', exact: true })).toHaveAttribute('href', '/on-tap');
      const trigger = shortcuts.getByRole('button', { name: 'Thêm', exact: true });
      const more = await openMore(page);
      await expect(more.getByRole('listitem')).toHaveCount(2);
      await expect(more.locator('a[href="/xung-ho"], a[href="/phuong-ngu"], a[href="/bat-dau"]')).toHaveCount(0);
      await expect(more.getByRole('button', { name: 'Miền khác nói thế nào?' })).toHaveCount(0);
      await expect(more.getByRole('link', { name: 'Tiến độ' })).toHaveAttribute('href', '/tien-do');
      await assertTouchBoxes(page, '.ct-sheet-row', 2);
      expect(await more.locator('.ct-sheet-row').evaluateAll((rows) => rows.every((row) => row.getBoundingClientRect().height >= 48))).toBe(true);
      const note = more.getByText('Có thể học trước · Nội dung đang chờ duyệt');
      await note.scrollIntoViewIfNeeded();
      await expect(note).toBeInViewport({ ratio: 1 });
      const title = 'Huy hiệu & nhắc học';
      await more.getByRole('button', { name: title, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog.getByRole('button', { name: 'Đóng', exact: true })).toBeFocused();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(dialog.getByRole('list', { name: 'Tuần này' }).getByRole('listitem')).toHaveCount(7);
      await expect(dialog.getByLabel(/Số lần đóng băng chuỗi đang có/)).toBeVisible();
      await expect(dialog.getByRole('region', { name: 'Tổng kết tuần' })).toBeVisible();
      await dialog.getByText(/Huy hiệu \(/).click();
      await expect(dialog.getByRole('list', { name: 'Huy hiệu' })).toBeVisible();
      await dialog.getByText('Mục tiêu & nhắc học').click();
      await expect(dialog.getByRole('group', { name: 'Mục tiêu mỗi ngày' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Quay lại' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(more).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(more).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(more).toBeVisible();
      await page.mouse.click(2, 2);
      await expect(more).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await expect(chapter.locator('.world-hud a[href="/kiem-tra/u1"]')).toBeVisible();
      await stops.nth(3).click();
      await expect(page).toHaveURL(/\/bai-hoc\/u1l4$/);
    });
  }

  for (const [width, height] of [[320, 640], [390, 844], [1280, 800]] as const) {
    for (const language of ['vi', 'en'] as const) {
      // Nhân vật theo số thứ tự chương (lẻ Bà Năm, chẵn Mai): 5 chương thanh, vần chèn trước u1 nên các chương sau đổi nhau
      for (const [unit, cast] of [['u1', 'Mai'], ['u2', 'Bà Năm'], ['u3', 'Mai']] as const) {
        test(`bản đồ không đè bảng tên, nhà hoặc chữ · ${width}px · ${language} · ${cast}${unit === 'u3' ? ' (chương 3)' : ''}`, async ({ page }, testInfo) => {
          test.skip((testInfo.project.name === 'android-nho-320') !== (width === 320), 'Mỗi kích thước chỉ kiểm một lần');
          await page.setViewportSize({ width, height });
          await page.addInitScript(() => {
            const fixture = new URL(location.href).searchParams;
            if (!fixture.has('layoutLesson')) return;
            const unit = fixture.get('layoutUnit')!;
            const lesson = Number(fixture.get('layoutLesson'));
            const language = fixture.get('layoutLang');
            const now = new Date();
            const at = now.toISOString();
            const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
            const completed = Array.from({ length: lesson - 1 }, (_, n) => [unit + 'l' + (n + 1), { at, best: 1, times: 1 }]);
            localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { seenBubbleIntro: true, reducedMotion: true, lastHomeReminderDay: day } }));
            localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: {
              preferences: { uiLanguage: language }, profile: { onboarded: true, level: 1, skipIntro: true }, activity: { [day]: 420 }
            } }));
            localStorage.setItem('becutit.progress', JSON.stringify({ version: 1, state: {
              lessons: Object.fromEntries(completed), testedOut: unit === 'u3' ? { u1: at, u2: at } : unit === 'u2' ? { u1: at } : {}, dailyGoal: 10
            } }));
          });
          for (const lesson of [1, 2, 3, 4]) {
            await page.goto('/?layoutUnit=' + unit + '&layoutLesson=' + lesson + '&layoutLang=' + language);
            const map = page.locator('.ct-map').first();
            await expect(map.locator('a[aria-current="step"]')).toHaveAttribute('href', '/bai-hoc/' + unit + 'l' + lesson);
            await expect(map.locator('.map-cast > span')).toHaveText(cast);
            await expect(map.locator('.active-pin')).toHaveCount(0);
            await expect(map.locator('.pin-copy small.sr-only').filter({ hasText: language === 'vi' ? /^Đã xong$/ : /^Done$/ })).toHaveCount(lesson - 1);
            await page.evaluate(() => document.fonts.ready.then(() => true));
            const collisions = await map.evaluate((scene, desktop) => {
              const issues: string[] = [];
              const rect = (selector: string) => scene.querySelector(selector)!.getBoundingClientRect();
              const overlap = (a: DOMRect, b: DOMRect) =>
                a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2;
              if (overlap(rect('.mission'), rect('.map-cast > span'))) issues.push('thẻ Học tiếp · bảng tên');
              if (desktop) {
                const house = rect('.map-diorama');
                for (const stop of scene.querySelectorAll('.ct-map-stop, .mission')) {
                  if (overlap(stop.getBoundingClientRect(), house)) issues.push('chặng · nhà: ' + stop.textContent);
                }
              }
              // Đo tọa độ thật của nét chấm bên cạnh từng dòng chữ, không dùng cả hình chữ nhật SVG.
              const paths = [...scene.querySelectorAll<SVGPathElement>('.ct-map-segment path:last-child')];
              const trails = paths.flatMap((path, index) => {
                const screen = path.getScreenCTM()!;
                const length = path.getTotalLength();
                const point = (p: SVGPathElement, at: number) => p.getPointAtLength(at).matrixTransform(p.getScreenCTM()!);
                const next = paths[index + 1];
                if (next) {
                  const a = point(path, length - 0.05), b = point(path, length);
                  const c = point(next, 0), d = point(next, 0.05);
                  const angle = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(d.y - c.y, d.x - c.x);
                  if (Math.hypot(b.x - c.x, b.y - c.y) > 0.1 || Math.abs(angle) > 0.03) issues.push('tiếp tuyến nối hàng ' + index);
                }
                if (path.getAttribute('d') !== path.previousElementSibling?.getAttribute('d')) issues.push('hai nét lệch tim');
                if (getComputedStyle(path).strokeLinecap !== 'round' || getComputedStyle(path.previousElementSibling!).strokeLinecap !== 'round') {
                  issues.push('đầu nét không bo tròn');
                }
                return Array.from({ length: 241 }, (_, i) => path.getPointAtLength(length * i / 240).matrixTransform(screen));
              });
              for (const label of scene.querySelectorAll('.pin-copy strong, .pin-copy small:not(.sr-only)')) {
                const range = document.createRange();
                range.selectNodeContents(label);
                if ([...range.getClientRects()].some((r) => trails.some(({ x, y }) =>
                  x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2))) {
                  issues.push('đường chấm · ' + label.textContent);
                }
              }
              return issues;
            }, width === 1280);
            expect(collisions, `${unit} / ${cast} / bài ${lesson} / ${language}`).toEqual([]);
          }
          if (unit !== 'u1') return;

          const shortcuts = page.locator('.ct-shortcuts');
          const labels = shortcuts.locator(':scope > :is(a, button) > span:last-child');
          await expect(labels).toHaveCount(2);
          const gaps = await labels.evaluateAll((nodes) => {
            const rects = nodes.map((label) => {
              const range = document.createRange();
              range.selectNodeContents(label);
              return range.getBoundingClientRect();
            });
            return rects.slice(1).map((rect, i) => rect.left - rects[i].right);
          });
          expect(Math.min(...gaps), `Khoảng cách nhãn: ${gaps.join(', ')}`).toBeGreaterThanOrEqual(6);

          if (width === 320 && language === 'en') {
            const dialog = await openBadges(page, true);
            const badges = dialog.locator('summary').filter({ hasText: /Badges \(\d+\/\d+\)/ });
            const goal = dialog.getByText('Goal & reminders', { exact: true });
            await expect(goal).toBeVisible();
            await expect(badges).toBeVisible();
            const heightOf = (summary: Element) => summary.closest('details')!.getBoundingClientRect().height;
            expect(await goal.evaluate(heightOf)).toBe(await badges.evaluate(heightOf));
            await badges.click();
            await expect(dialog.getByRole('list', { name: 'Badges' })).toBeVisible();
            const cells = dialog.getByRole('region', { name: 'Weekly summary' }).getByRole('listitem');
            await expect(cells).toHaveCount(3);
            expect(await cells.evaluateAll((nodes) => nodes.map((cell) => cell.scrollWidth - cell.clientWidth)))
              .toEqual([0, 0, 0]);
            const sizes = await dialog.evaluate((sheet) => {
              const { left, right } = sheet.getBoundingClientRect();
              return {
                scroll: sheet.scrollWidth,
                client: sheet.clientWidth,
                margins: [...sheet.querySelectorAll(':scope > div > :is(section, [role=region], details)')].map((card) => {
                  const rect = card.getBoundingClientRect();
                  return [rect.left - left, right - rect.right];
                })
              };
            });
            expect(sizes.scroll).toBeLessThanOrEqual(sizes.client);
            expect(sizes.margins).toHaveLength(4);
            for (const [left, right] of sizes.margins) expect(left).toBeCloseTo(right, 1);
          }
        });
      }
    }
  }

  test('ngoại tuyến: giải thích ngay, làm lại cuối bài rồi mới mở Ôn tập riêng', async ({ page, context }) => {
    test.setTimeout(60_000);
    await skipIntroForRegularPath(page);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await expect(page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ })).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).click();
    const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const choices = page.getByRole('group', { name: VI.choices });
    await press(VI.teachNext);
    await choices.getByRole('button').filter({ hasNotText: 'hello' }).first().click();
    const feedback = page.getByRole('status').filter({ hasText: '“xin chào” = hello.' });
    await expect(feedback).toContainText('Bạn sẽ làm lại câu này ở cuối bài.');
    await assertMobileLayout(page);
    await press(VI.next);
    for (const [index, answer] of ['thank you', 'goodbye', 'sorry; excuse me', 'xin chào', 'cảm ơn'].entries()) {
      if (index < 3) await press(VI.teachNext);
      await choices.getByRole('button', { name: answer, exact: true }).click();
      await press(VI.next);
    }
    const bank = page.getByRole('group', { name: VI.wordBank });
    for (const word of ['Chào', 'chị', 'ạ']) await bank.getByRole('button', { name: word, exact: true }).click();
    await press(VI.check);
    await press(VI.next);
    await press('tạm biệt');
    await press(VI.next);
    await expect(page.getByText('Làm lại', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '“xin chào” nghĩa là gì?' })).toBeVisible();
    await press('hello');
    await press(VI.next);
    await expect(page.getByText('Đúng ngay lần đầu: 88%')).toBeVisible();
    await expect(page.getByTestId('xp-final')).toHaveAttribute('aria-label', '+19 XP');
    await page.getByRole('link', { name: 'Về lộ trình' }).click();
    await page.getByRole('link', { name: 'Ôn tập', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lỗi gần đây (1)' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Thẻ đến hạn (0)' })).toBeVisible();
    await press('Làm lại 1 câu');
    await press('hello');
    await press(VI.next);
    await expect(page.getByRole('heading', { name: 'Hôm nay ôn xong rồi!' })).toBeVisible();
  });

  test('đi hết unit 1; XP và chuỗi ngày còn sau khi tải lại; câu sai vào khu Ôn tập', async ({ page }) => {
    test.setTimeout(150_000);
    await skipIntroForRegularPath(page);
    await page.goto('/');
    await expect(page.getByTestId('xp')).toHaveText('0');
    await page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).click();
    const memory = new Map<string, string>();
    for (const id of ['u1l1', 'u1l2', 'u1l3', 'u1l4']) {
      await expect(page).toHaveURL(new RegExp(`/bai-hoc/${id}$`));
      await solveLesson(page, VI, memory);
      await expect(page.getByText('1 ngày liên tiếp', { exact: true })).toHaveCount(id === 'u1l1' ? 1 : 0);
      await page.getByRole('link', { name: /^Học tiếp:/ }).click();
    }
    // Bài cuối unit là tình huống đã duyệt: làm xong mới sang unit 2 (chi tiết màn ở tinh-huong.spec.ts)
    await expect(page).toHaveURL(/\/bai-hoc\/u1l5$/);
    await finishUnit1Dialogue(page);
    await page.getByRole('button', { name: 'Xem tổng kết' }).click();
    await expect(page.getByRole('link', { name: /^Học tiếp: Số từ 1 đến 5/ })).toBeVisible();
    await page.getByRole('link', { name: 'Về lộ trình' }).click();

    const unit1 = (await openChapters(page)).getByRole('button', { name: /^Chào hỏi & xưng hô/ });
    await expect(unit1).toContainText('5 / 5 chặng');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: /Học tiếp/ }).first()).toContainText('Số từ 1 đến 5');
    const xp = await readStat(page, 'xp');
    expect(xp).toBeGreaterThanOrEqual(40); // 5 bài, riêng 4 bài thường đã tối thiểu 10 XP mỗi bài
    await expect(page.getByTestId('streak')).toHaveText("1");
    await openBadges(page);
    await expect(page.getByRole('dialog').locator('li[aria-label$="đã học"]')).toHaveCount(1);

    await page.reload();
    await expect(page.getByTestId('xp')).toHaveText(String(xp));
    await expect(page.getByTestId('streak')).toHaveText("1");
    await openChapters(page);
    await expect(unit1).toContainText('5 / 5 chặng');
    await page.keyboard.press('Escape');

    // Lần đầu chọn đại nên chắc chắn có câu sai => “Lỗi gần đây” có ngay; thẻ SM-2 (A4) đến hạn từ ngày mai
    await page.getByRole('navigation').getByRole('link', { name: 'Luyện tập' }).click();
    await page.getByRole('link', { name: /Ôn tập hôm nay/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ôn tập' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Lỗi gần đây \([1-9]\d*\)/ })).toBeVisible();
    await assertMobileLayout(page);

    // Hôm sau: chuỗi vẫn giữ (hôm nay chưa học vẫn tính tới hôm qua), thẻ ôn đến hạn
    // 23:59 ngày mai (giờ máy): vẫn là “hôm sau” và thẻ tạo hôm nay (hạn +1 ngày) đã đến hạn. Trước đây +26 giờ
    // => chạy sau 22:00 thì nhảy sang ngày kia, chuỗi về 0 (test trượt theo giờ chạy)
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(23, 59, 0, 0);
    await page.clock.install({ time: tomorrow });
    await page.goto('/');
    await expect(page.getByTestId('streak')).toHaveText("1");
    const reviewLink = page.getByRole('link', { name: /Ôn tập.*\d+ thẻ đến hạn/ });
    const badge = reviewLink.locator('small');
    const due = Number(await badge.textContent());
    expect(due).toBeGreaterThan(0);
    await expect(reviewLink).toHaveAccessibleName(`Ôn tập, ${due} thẻ đến hạn`);
    const [countBox, labelBox, linkBox] = await Promise.all([badge.boundingBox(), reviewLink.locator('span').boundingBox(), reviewLink.boundingBox()]);
    expect(countBox!.x).toBeGreaterThanOrEqual(labelBox!.x + labelBox!.width);
    expect(countBox!.x + countBox!.width).toBeLessThanOrEqual(linkBox!.x + linkBox!.width);
    await reviewLink.click();
    await page.getByRole('button', { name: /^Ôn \d+ thẻ$/ }).click();
    await page.getByRole('button', { name: 'Lật thẻ' }).click();
    await page.getByRole('button', { name: 'Nhớ' }).click();
    await expect(page.getByText(due > 1 ? /^Thẻ 2\// : /Xong! Nhớ được 1\//)).toBeVisible();
  });

  test('kiểm tra vượt unit: đạt ≥ 80% đi tiếp nhưng không ghi bài bỏ qua là đã học', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/kiem-tra/u1');
    await expect(page.getByRole('heading', { level: 1, name: /Kiểm tra vượt/ })).toBeVisible();
    await assertMobileLayout(page);
    // Lần 1: chọn đại (học đáp án), chưa đạt => không bị phạt, được thử lại
    const memory = new Map<string, string>();
    const S: Strings = { ...VI, summary: /Kiểm tra vượt/ };
    await page.getByRole('button', { name: 'Bắt đầu kiểm tra' }).click();
    await solveLesson(page, S, memory);
    for (let attempt = 0; attempt < 3; attempt++) {
      const status = page.getByRole('status').filter({ hasText: /%/ });
      if (/Bạn đã vượt unit/.test((await status.textContent()) ?? '')) break;
      await page.getByRole('button', { name: 'Thử lại' }).click();
      await solveLesson(page, S, memory);
    }
    await expect(page.getByRole('status').filter({ hasText: 'Bạn đã vượt unit này' })).toBeVisible();
    await page.getByRole('link', { name: 'Về lộ trình' }).click();
    const chapters = await openChapters(page);
    const passed = chapters.getByRole('button', { name: /^Chào hỏi & xưng hô/ });
    await expect(passed).toContainText('Đã vượt');
    await expect(passed.getByText('0 / 5 chặng')).toHaveCount(0);
    await passed.click();
    const unit = page.getByRole('region', { name: /Chào hỏi & xưng hô/ });
    await expect(unit.getByText('Đã vượt', { exact: true })).toBeVisible();
    await expect(unit.getByText('0 / 5 chặng')).toHaveCount(0);
    await expect(unit.locator('a[data-state="skipped"]')).toHaveCount(5);
    await expect(unit.locator('a[data-state="done"]')).toHaveCount(0);
    await unit.getByRole('button', { name: 'Về bài đang học' }).click();
    await expect(page.locator('a[aria-current="step"][href="/bai-hoc/u2l1"]')).toBeVisible();
    expect(await page.locator('text=/tim|năng lượng|hearts|energy/i').count()).toBe(0);
  });

  test('tab Luyện tập có 7 lối vào; trang chủ có skeleton rồi lộ trình', async ({ page }) => {
    // Chậm hơn mức chờ 1 s của main.tsx: hết thời hạn phải hiện khung xương (skeleton), không trắng màn
    await page.route('**/assets/PathHomeRoute-*.js', async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.locator('[aria-busy="true"]')).toBeVisible();
    await expect(page.getByRole('link', { name: /Bắt đầu bài đầu tiên/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ôn tập', exact: true })).toBeVisible();
    await assertMobileLayout(page);
    await page.goto('/luyen-tap-chung');
    await expect(page.getByRole('heading', { level: 1, name: 'Luyện tập' })).toBeVisible();
    await expect(page.locator('.practice-hero a')).toHaveAttribute('href', '/on-tap');
    await assertTouchBoxes(page, '.feature-leaf a', 7);
  });
});

test.describe('GĐ1 Lộ trình — giao diện tiếng Anh', () => {
  test.use({ locale: 'en-US' });

  test('English UI: home, lesson, summary, review không tràn ở màn nhỏ', async ({ page }) => {
    await skipIntroForRegularPath(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Hi there!' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Start your first lesson/ })).toBeVisible();
    await assertMobileLayout(page);
    await page.getByRole('link', { name: /Start your first lesson/ }).click();
    await assertTouchBoxes(page, '.lesson-paper .q-top button', 1);
    await solveLesson(page, EN, new Map(), () => assertMobileLayout(page));
    await expect(page.getByText(/Right first time: \d+%/)).toBeVisible();
    await assertMobileLayout(page);
    // Bài 2 có đủ dạng: đại từ, điền từ, nghe, luyện thanh, ghép câu — kiểm bố cục ở mọi câu
    await page.getByRole('link', { name: /^Continue: Older and younger/ }).click();
    await solveLesson(page, EN, new Map(), () => assertMobileLayout(page));
    await assertMobileLayout(page);
    await page.getByRole('link', { name: 'Back to path' }).click();
    await expect(page.getByTestId('xp')).not.toHaveText('0');
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Practice' }).click();
    await page.getByRole('link', { name: /Review today/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    await assertMobileLayout(page);
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Practice' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Practice' })).toBeVisible();
    await assertTouchBoxes(page, '.feature-leaf a', 7);
    await assertMobileLayout(page);
  });
});
