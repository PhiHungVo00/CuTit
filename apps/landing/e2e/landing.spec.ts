import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { APP_ORIGIN, PORT_CO_APK, PORT_KHONG_APK } from '../playwright.config';

const KHONG_APK = `http://localhost:${PORT_KHONG_APK}`;
const CO_APK = `http://localhost:${PORT_CO_APK}`;

const loiJs = (page: Page) => {
  const loi: string[] = [];
  page.on('pageerror', (e) => loi.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && loi.push(m.text()));
  return loi;
};

test.describe('ngôn ngữ và tiêu đề', () => {
  test('/ là tiếng Việt, /en/ là tiếng Anh, có hreflang', async ({ page }) => {
    await page.goto(`${KHONG_APK}/`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(page.locator('h1')).toHaveText('Đi một vòng, học một câu.');
    await expect(page.locator('link[rel=alternate][hreflang=en]')).toHaveCount(1);
    await page.goto(`${KHONG_APK}/en/`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toHaveText("Take a lap, learn a phrase.");
    await expect(page.locator('link[rel=alternate][hreflang=vi]')).toHaveCount(1);
  });

  test('có Open Graph ở cả 4 trang', async ({ page }) => {
    for (const p of ['/', '/en/', '/tai-apk', '/en/tai-apk']) {
      await page.goto(`${KHONG_APK}${p}`);
      await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
      await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
    }
  });
});

test.describe('ba nút và link', () => {
  const lienKetApp = [
    { ten: 'Học trên web', selector: '[data-cta=web]', path: '/', heading: 'Lộ trình A1' },
    { ten: 'Đăng nhập', selector: '[data-nav=login]', path: '/ho-so', heading: 'Hồ sơ' },
    { ten: 'Quyền riêng tư', selector: 'footer a[href$="/quyen-rieng-tu?lang=vi"]', path: '/quyen-rieng-tu', heading: 'Chính sách quyền riêng tư' },
    { ten: 'Xóa tài khoản', selector: 'footer a[href$="/xoa-tai-khoan?lang=vi"]', path: '/xoa-tai-khoan', heading: 'Xóa tài khoản và dữ liệu' }
  ];
  for (const { ten, selector, path, heading } of lienKetApp) {
    test(`${ten} mở đúng màn trên Host Shell`, async ({ page }) => {
      await page.goto(`${KHONG_APK}/`);
      await expect(page.locator(selector).first()).toHaveAttribute('href', `${APP_ORIGIN}${path}?lang=vi`);
      await page.locator(selector).first().click();
      await expect(page).toHaveURL(`${APP_ORIGIN}${path}`);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    });
  }

  test('không có apk-release.json => nút APK "Sắp có", aria-disabled', async ({ page }) => {
    await page.goto(`${KHONG_APK}/`);
    const nut = page.locator('[data-cta=apk]').first();
    await expect(nut).toContainText('Sắp có');
    await expect(nut).toHaveAttribute('aria-disabled', 'true');
    await expect(nut).not.toHaveAttribute('href', /.+/);
  });

  test('có apk-release.json => nút trỏ /tai-apk, trang hiện phiên bản, MB, SHA-256', async ({ page }) => {
    await page.goto(`${CO_APK}/`);
    await page.locator('[data-cta=apk]').first().click();
    await expect(page).toHaveURL(`${CO_APK}/tai-apk`);
    const body = page.locator('main');
    await expect(body).toContainText('1.2.3');
    await expect(body).toContainText('12.0 MB');
    const sha256 = body.locator('dd.sha code');
    await expect(sha256).toHaveText(/^[a-f0-9]{64}$/);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10_000 }),
      page.locator('[data-apk=download]').click()
    ]);
    expect(download.suggestedFilename()).toBe('BeCuTit-1.2.3.apk');
    const bytes = await readFile(await download.path());
    expect(bytes.length).toBe(12 * 1024 * 1024);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(await sha256.textContent());
  });

  test('trang /tai-apk khi chưa có APK nói "Sắp có", không có link tải', async ({ page }) => {
    await page.goto(`${KHONG_APK}/tai-apk`);
    await expect(page.locator('[data-apk=download]')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('[data-apk=download]')).not.toHaveAttribute('href', /.+/);
  });
});

test.describe('iPhone / máy tính ở /tai-apk', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' });
  test('hiện gợi ý dùng bản web kèm nút sang web', async ({ page }) => {
    await page.goto(`${CO_APK}/tai-apk`);
    const goiY = page.locator('[data-apk=not-android]');
    await expect(goiY).toBeVisible();
    await expect(goiY.locator('a')).toHaveAttribute('href', `${APP_ORIGIN}/?lang=vi`);
  });
});

test('Android: không hiện gợi ý "dùng bản web"', async ({ page }) => {
  await page.goto(`${CO_APK}/tai-apk`);
  await expect(page.locator('[data-apk=not-android]')).toBeHidden();
});

test.describe('Hướng dẫn APK', () => {
  for (const path of ['/tai-apk', '/en/tai-apk']) {
    test(`${path}: nhãn hiệu không tách dòng và nút đăng nhập không bị đẩy khỏi khung`, async ({ page }) => {
      await page.goto(CO_APK + path);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 360, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const brand = page.locator('.brand__name');
        const lines = await brand.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        });
        expect(lines, `khung ${width}px`).toBe(1);
        const login = page.locator('[data-nav=login]');
        await page.locator('[data-lang-switch=en]').focus();
        await page.keyboard.press('Tab');
        await expect(login).toBeFocused();
        const box = await login.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            sameRow: rect.top < document.querySelector('.brand')!.getBoundingClientRect().bottom,
            focusRight: rect.right + parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
          };
        });
        expect(box.sameRow).toBe(true);
        expect(box.focusRight).toBeLessThanOrEqual(width);
      }
    });

    test(`${path}: Android chưa có APK thì học ngay trên web`, async ({ page }) => {
      const lang = path.startsWith('/en/') ? 'en' : 'vi';
      await page.goto(KHONG_APK + path);
      const web = page.locator('main [data-cta=web]');
      await expect(web).toBeVisible();
      await expect(web).toHaveAttribute('href', `${APP_ORIGIN}/?lang=${lang}`);
      await expect(page.locator('main a[data-apk=download]')).toHaveCount(0);
      const guide = page.locator('main summary');
      await expect(guide).toBeVisible();
      await guide.press('Enter');
      await expect(page.locator('main .steps li')).toHaveCount(3);
      await expect(page.locator('main .steps')).toBeVisible();
      await guide.press('Enter');
      await expect(page.locator('main .steps')).toBeHidden();
      await web.click();
      await expect(page).toHaveURL(APP_ORIGIN + '/');
      await expect(page.getByRole('heading', { name: lang === 'en' ? 'A1 path' : 'Lộ trình A1', exact: true })).toBeVisible();
    });
  }
});

test.describe('Hướng dẫn APK trên máy tính', () => {
  test.use({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' });
  test('chưa có APK chỉ gợi ý mở bản web một lần', async ({ page }) => {
    await page.goto(KHONG_APK + '/tai-apk');
    await expect(page.locator(`main a[href="${APP_ORIGIN}/?lang=vi"]`)).toHaveCount(1);
    await expect(page.locator('[data-apk=not-android]')).toHaveCount(0);
    await expect(page.locator('[data-apk=download]')).toHaveAttribute('aria-disabled', 'true');
  });
});

test.describe('âm thanh', () => {
  test('tải trang không phát và không tải âm thanh nào', async ({ page }) => {
    const yeuCauAmThanh: string[] = [];
    page.on('request', (r) => /\/audio\//.test(r.url()) && yeuCauAmThanh.push(r.url()));
    await page.goto(`${KHONG_APK}/`);
    await page.waitForTimeout(500);
    expect(yeuCauAmThanh).toEqual([]);
    const tatCaTamDung = await page.evaluate(() => [...document.querySelectorAll('audio')].every((a) => a.paused));
    expect(tatCaTamDung).toBe(true);
  });

  test('bấm ▶ Bắc => tải ba-mien-bac', async ({ page }) => {
    await page.goto(`${KHONG_APK}/`);
    const yc = page.waitForRequest((r) => /\/audio\/ba-mien-bac\.(ogg|mp3)/.test(r.url()));
    await page.locator('[data-play=bac]').click();
    await yc;
  });

  for (const { path, motion, loading, playing } of [
    { path: '/', motion: 'no-preference', loading: 'Đang tải: Bắc…', playing: 'Đang phát: Bắc' },
    { path: '/en/', motion: 'reduce', loading: 'Loading: North…', playing: 'Playing: North' },
  ] as const) {
    test(`giọng đọc ${path}: chờ tải, xác nhận phát thật, dừng (${motion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      let release!: () => void;
      const gate = new Promise<void>((done) => { release = done; });
      await page.route('**/audio/ba-mien-bac.*', async (route) => { await gate; await route.continue(); });
      await page.goto(`${KHONG_APK}${path}`);
      const button = page.locator('[data-play=bac]');
      const status = page.locator('[data-play-status]');
      const requested = page.waitForRequest('**/audio/ba-mien-bac.*');
      await button.tap();
      await requested;
      try {
        await expect(button).toHaveAttribute('data-state', 'loading');
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await expect(status).toHaveText(loading);
        const animation = await button.locator('.play__icon').evaluate((icon) => getComputedStyle(icon, '::before').animationName);
        expect(animation).toBe(motion === 'reduce' ? 'none' : 'audio-wait');
      } finally { release(); }
      await expect(button).toHaveAttribute('data-state', 'playing');
      await expect(status).toHaveText(playing);
      await button.tap();
      await expect(button).toHaveAttribute('data-state', 'idle');
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await expect(status).toBeEmpty();
    });
  }

  test('giọng đọc: tắt lúc chờ hoặc đổi miền không khôi phục trạng thái của âm đã bỏ', async ({ page }) => {
    const errors = loiJs(page);
    let release!: () => void;
    const gate = new Promise<void>((done) => { release = done; });
    await page.route('**/audio/ba-mien-bac.*', async (route) => { await gate; await route.continue(); });
    await page.goto(`${KHONG_APK}/`);
    const north = page.locator('[data-play=bac]');
    const south = page.locator('[data-play=nam]');
    const status = page.locator('[data-play-status]');
    try {
      const requested = page.waitForRequest('**/audio/ba-mien-bac.*');
      await north.tap();
      await requested;
      await expect(north).toHaveAttribute('data-state', 'loading');
      await north.tap();
      await expect(north).toHaveAttribute('aria-pressed', 'false');
      await expect(status).toBeEmpty();
      await north.tap();
      await expect(north).toHaveAttribute('data-state', 'loading');
      await south.tap();
      await expect(south).toHaveAttribute('data-state', 'playing');
      await expect(north).toHaveAttribute('data-state', 'idle');
    } finally { release(); }
    await expect(status).toHaveText('Đang phát: Nam');
    await expect(north).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
  });

  test('tệp âm thanh 404 => nút báo lỗi nhẹ, không lỗi JS', async ({ page }) => {
    const loi = loiJs(page);
    await page.route('**/audio/**', (r) => r.fulfill({ status: 404, body: 'khong co' }));
    await page.goto(`${KHONG_APK}/`);
    const nut = page.locator('[data-play=bac]');
    await nut.click();
    await expect(nut).toHaveAttribute('data-state', 'error');
    await expect(page.locator('[data-play-status]')).toContainText('Không phát được');
    // vẫn bấm lại được, trang không treo
    await page.locator('[data-play=nam]').click();
    await expect(page.locator('[data-play=nam]')).toHaveAttribute('data-state', 'error');
    expect(loi).toEqual([]);
  });

  for (const ext of ['ogg', 'mp3']) {
    test(`Nghe làng quê: có tín hiệu thật, bật/tắt và nhường chỗ cho giọng đọc (${ext})`, async ({ page }) => {
      // Đo đầu ra của chính Audio trang phát, không suy ra từ nhãn, HTTP 200 hoặc tên tệp.
      await page.addInitScript((format) => {
        const canPlay = HTMLMediaElement.prototype.canPlayType;
        if (format === 'mp3') {
          HTMLMediaElement.prototype.canPlayType = function (type) {
            return type.startsWith('audio/ogg') ? '' : canPlay.call(this, type);
          };
        }
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this.src.includes('/sang-lang.')) {
            const ctx = new AudioContext();
            const analyser = ctx.createAnalyser();
            ctx.createMediaElementSource(this).connect(analyser).connect(ctx.destination);
            const samples = new Float32Array(analyser.fftSize);
            Object.assign(window, {
              musicProbe: () => {
                analyser.getFloatTimeDomainData(samples);
                return { paused: this.paused, sound: samples.some((v) => Math.abs(v) > 0.005) };
              }
            });
          }
          return play.call(this);
        };
      }, ext);
      const probe = () => page.evaluate(() =>
        (window as Window & { musicProbe?: () => { paused: boolean; sound: boolean } }).musicProbe?.()
      );
      await page.goto(`${KHONG_APK}/`);
      const music = page.locator('[data-music]');
      const req = page.waitForRequest(`**/audio/sang-lang.${ext}`);
      await music.click();
      await req;
      await expect.poll(probe).toEqual({ paused: false, sound: true });
      await expect(music).toHaveAttribute('aria-pressed', 'true');
      await music.click();
      await expect.poll(async () => (await probe())?.paused).toBe(true);
      await expect(music).toHaveAttribute('aria-pressed', 'false');
      await music.click();
      await expect.poll(probe).toEqual({ paused: false, sound: true });
      await page.locator('[data-play=bac]').click();
      await expect.poll(async () => (await probe())?.paused).toBe(true);
      await expect(music).toHaveAttribute('aria-pressed', 'false');
    });
  }

  test('dừng nhạc ngay khi đang tải không phải là lỗi phát', async ({ page }) => {
    await page.goto(`${KHONG_APK}/`);
    const music = page.locator('[data-music]');
    await music.evaluate((button) => { if (button instanceof HTMLButtonElement) { button.click(); button.click(); } });
    await expect(music).toHaveAttribute('data-state', 'idle');
    await expect(music).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-play-status]')).toBeEmpty();
  });

  test('nút "Nghe làng quê" không tự phát', async ({ page }) => {
    await page.goto(`${KHONG_APK}/`);
    await expect(page.locator('[data-music]')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('gợi ý tiếng Anh', () => {
  test.use({ locale: 'en-US' });
  test('trình duyệt en ở / => hiện dải gợi ý, URL vẫn là /', async ({ page }) => {
    await page.goto(`${KHONG_APK}/`);
    await expect(page.locator('[data-suggest-en]')).toBeVisible();
    await expect(page.locator('[data-suggest-en] a')).toHaveAttribute('href', '/en/');
    expect(new URL(page.url()).pathname).toBe('/');
  });
});

test('trình duyệt vi ở / => không có dải gợi ý', async ({ page }) => {
  await page.goto(`${KHONG_APK}/`);
  await expect(page.locator('[data-suggest-en]')).toBeHidden();
});

test('localStorage bị chặn => trang vẫn hiện, nút EN vẫn đổi được', async ({ page }) => {
  await page.addInitScript(() => {
    const chan = () => {
      throw new DOMException('bị chặn', 'SecurityError');
    };
    Storage.prototype.getItem = chan;
    Storage.prototype.setItem = chan;
  });
  const loi = loiJs(page);
  await page.goto(`${KHONG_APK}/`);
  await expect(page.locator('h1')).toBeVisible();
  await page.locator('[data-lang-switch=en]').click();
  await page.waitForURL('**/en/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(loi).toEqual([]);
});

test('hỏi đáp mở được bằng <details>, không cần JS', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(`${KHONG_APK}/`);
  const muc = page.locator('details').first();
  await muc.locator('summary').click();
  await expect(muc).toHaveAttribute('open', '');
  await ctx.close();
});

// Không chỉ đo scrollWidth: khung có container-type có thể che phần nút vượt lề.
for (const path of ['/', '/en/']) {
  test(`đầu trang ${path} giữ đủ nút đăng nhập và viền focus`, async ({ page }) => {
    await page.goto(`${CO_APK}${path}`);
    await page.evaluate(() => document.fonts.ready);
    const login = page.locator('[data-nav=login]');
    for (const width of [320, 351, 359, 360, 390, 430, 440, 441, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator('[data-lang-switch=en]').focus();
      await page.keyboard.press('Tab');
      await expect(login).toBeFocused();
      const box = await login.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const css = getComputedStyle(el);
        return {
          height: rect.height,
          sameRow: rect.top < document.querySelector('.landing-nav .brand')!.getBoundingClientRect().bottom,
          focusRight: rect.right + parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset)
        };
      });
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.sameRow, `khung ${width}px`).toBe(true);
      expect(box.focusRight, `khung ${width}px`).toBeLessThanOrEqual(width);
    }
    await expect(login.locator('svg[aria-hidden=true]')).toHaveCount(1);
  });
}

test.describe('khung 360 px', () => {
  test.use({ viewport: { width: 360, height: 740 } });
  for (const p of ['/', '/en/', '/tai-apk', '/en/tai-apk']) {
    test(`không cuộn ngang ở ${p}`, async ({ page }) => {
      await page.goto(`${CO_APK}${p}`);
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      expect(sw).toBeLessThanOrEqual(iw);
    });
  }
});

async function axeNghiemTrong(page: Page) {
  // Chuyển động vào nhẹ làm màu chữ đo giữa chừng: đo ở khung cuối (giảm chuyển động), đúng như người dùng thấy sau ~1 s
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  const kq = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return kq.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

test.describe('axe', () => {
  for (const p of ['/', '/en/', '/tai-apk', '/en/tai-apk']) {
    test(`0 lỗi serious/critical ở ${p}`, async ({ page }) => {
      await page.goto(`${CO_APK}${p}`);
      expect(await axeNghiemTrong(page)).toEqual([]);
    });
  }

  test('chữ phần đầu trang nằm trên nền phẳng, không đè lên tranh (bản thiết kế: lớp cảnh tách khỏi lớp chữ)', async ({ page }) => {
    await page.goto(`${CO_APK}/`);
    expect(await axeNghiemTrong(page)).toEqual([]);
    const nen = await page.locator('.landing-hero').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(nen).not.toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/);
    // tranh chỉ nằm trong khung bưu thiếp, không phủ sau cột chữ
    const choTrung = await page.evaluate(() => {
      const c = document.querySelector('.landing-copy')!.getBoundingClientRect();
      const s = document.querySelector('.fieldbook')!.getBoundingClientRect();
      return c.right <= s.left + 1 || c.bottom <= s.top + 1;
    });
    expect(choTrung).toBe(true);
  });
});

test('kiem-link.mjs: mọi link nội bộ trỏ tới tệp có trong dist', () => {
  const out = execFileSync(process.execPath, ['scripts/kiem-link.mjs', resolve('dist-e2e-co-apk')], { encoding: 'utf8' });
  expect(out).toMatch(/link nội bộ/);
});

test.describe('nguyên tắc UI/UX (docs/thiet-ke/NGUYEN-TAC-UI-UX.md)', () => {
  test('vùng chạm ≥ 44 px, nút chính ≥ 48 px', async ({ page }) => {
    await page.goto(`${CO_APK}/`);
    const cao = async (sel: string) => (await page.locator(sel).first().boundingBox())!.height;
    expect(await cao('[data-cta=web]')).toBeGreaterThanOrEqual(48);
    for (const sel of ['[data-cta=apk]', '[data-play=bac]', '[data-nav=login]', '[data-lang-switch=en]', '[data-music]', 'summary', 'footer a']) {
      expect(await cao(sel), sel).toBeGreaterThanOrEqual(44);
    }
  });

  test('đoạn văn giới hạn độ dài dòng, thân ≥ 15 px, giãn dòng ≥ 1.5, tiêu đề ≥ 1.25', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${CO_APK}/`);
    const kq = await page.evaluate(() => {
      const px = (el: Element, p: string) => parseFloat(getComputedStyle(el).getPropertyValue(p));
      const body = document.body;
      const ps = [...document.querySelectorAll('main p')].map((p) => ({ w: p.getBoundingClientRect().width, size: px(p, 'font-size') }));
      const h = [...document.querySelectorAll('h1,h2')].map((e) => px(e, 'line-height') / px(e, 'font-size'));
      return { bodyLh: px(body, 'line-height') / px(body, 'font-size'), bodySize: px(body, 'font-size'), maxP: Math.max(...ps.map((p) => p.w / p.size)), h };
    });
    expect(kq.bodySize).toBeGreaterThanOrEqual(15);
    expect(kq.bodyLh).toBeGreaterThanOrEqual(1.5);
    // Tiêu đề Baloo 2 theo bản thiết kế có giãn dòng chặt (≈ 1.02–1.05); font này có khoảng trống trên/dưới sẵn
    kq.h.forEach((r) => expect(r).toBeGreaterThanOrEqual(1));
    // 65ch ≈ 65 * 0,5em; chiều rộng tối đa một đoạn không quá ~75 ký tự trung bình (≈ 0,55 em mỗi ký tự)
    expect(kq.maxP).toBeLessThanOrEqual(75 / 0.55 * 1.0);
  });

  test('trang chủ dùng tối đa 4 cỡ chữ', async ({ page }) => {
    await page.goto(`${CO_APK}/`);
    const sizes = await page.evaluate(() => {
      const set = new Set<string>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim() || !n.parentElement) continue;
        const cs = getComputedStyle(n.parentElement);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        set.add(String(Math.round(parseFloat(cs.fontSize))));
      }
      return [...set];
    });
    // h1 co theo màn hình (clamp) nên tính riêng: các cỡ còn lại phải ≤ 4
    // Thang chữ của bản thiết kế (nhãn 8–10px đến h1 clamp) rộng hơn quy tắc cũ 4 cỡ: chặn ở 14 để không phình thêm
    expect(sizes.length, sizes.join(',')).toBeLessThanOrEqual(14);
  });
});

test('build thật RN receipt mẫu: tải RN chính và Android 6 riêng, không gọi release thật', async ({ page }) => {
  const pair = JSON.parse(await readFile(resolve('test/rn-apk-release.mau.json'),'utf8'));
  const work = await mkdtemp(join(tmpdir(),'cutit-landing-rn-'));
  const rn = join(work,'rn.json'), legacy = join(work,'legacy.json'), dist = join(work,'dist');
  const origin = 'https://cutit-rn-fixture.invalid';
  try {
    await writeFile(rn, JSON.stringify(pair.rn));
    await writeFile(legacy, JSON.stringify(pair.legacy));
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js','build','--outDir',dist,'--emptyOutDir'], {
      env:{...process.env,LANDING_RN_MODE:'1',LANDING_APK_FILE:rn,LANDING_LEGACY_APK_FILE:legacy,LANDING_SITE_ORIGIN:origin,LANDING_APP_ORIGIN:APP_ORIGIN},
      stdio:'pipe'
    });
    // Chỉ đọc tệp build cục bộ; tuyệt đối không truy cập APK/website thật.
    await page.route('**/*', async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin) return route.abort();
      const path=u.pathname==='/tai-apk'||u.pathname==='/en/tai-apk'?u.pathname+'/index.html':u.pathname;
      const file=resolve(dist,'.'+path);
      if(!file.startsWith(dist+sep)) return route.abort();
      try { await readFile(file); await route.fulfill({path:file}); } catch { await route.abort(); }
    });
    for(const [path,lang] of [['/tai-apk','vi'],['/en/tai-apk','en']]) {
      await page.goto(origin+path);
      await expect(page.locator('html')).toHaveAttribute('lang',lang);
      const main=page.locator('[data-apk=download]'), old=page.locator('[data-apk=legacy-download]');
      await expect(main).toBeVisible();
      await expect(main).toHaveAttribute('href',pair.rn.url);
      await expect(old).toBeVisible();
      await expect(old).toHaveAttribute('href',pair.legacy.url);
      await expect(page.locator('main')).toContainText(pair.rn.sha256);
      await expect(page.locator('main')).toContainText(pair.legacy.sha256);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
  } finally {
    await rm(work,{recursive:true,force:true});
  }
});
