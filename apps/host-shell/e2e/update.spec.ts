import { expect, test } from '@playwright/test';
import { readAppVersion } from '../scripts/version.mjs';
import { writeVersions } from './versions';

/**
 * Kiểm và nhắc cập nhật với Gateway thật. Tệp phiên bản của Gateway e2e (TTL 0) do test ghi
 * với số tính từ `readAppVersion()` của bản build. Các ca mất mạng dùng page.route để giữ hoặc làm hỏng chunk.
 * Mỗi test trả cấu hình về "không yêu cầu gì" để không ảnh hưởng các spec khác.
 */
const { build } = readAppVersion();
const STATE_KEY = 'becutit.update';

test.afterEach(() => writeVersions());

const forced = (page: import('@playwright/test').Page) => page.getByRole('alertdialog', { name: 'Cần cập nhật để học tiếp' });

test.describe('Dự án 8 — cập nhật app (web)', () => {
  test('mất mạng khi đang tải giao diện cập nhật: trang vẫn dùng được', async ({ page, context }) => {
    let release!: () => void;
    const offline = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/assets/UpdateLayer-*.js', async (route) => {
      await offline;
      await route.abort('internetdisconnected');
    });
    const started = page.waitForRequest('**/assets/UpdateLayer-*.js');
    await page.goto('/');
    await started;
    await context.setOffline(true);
    const failed = page.waitForEvent('requestfailed', { predicate: (r) => /\/UpdateLayer-/.test(r.url()) });
    release();
    await failed;
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Học', exact: true })).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
  });

  test('426 vẫn khóa khi có mạng lại và được giữ qua lần tải lại', async ({ page, context }) => {
    // Giữ cache "đủ mới" và chặn lần kiểm tiếp theo để chỉ có 426 quyết định khóa.
    await page.addInitScript(([key, currentBuild]) => {
      localStorage.setItem(key, JSON.stringify({
        lastCheckAt: Date.now(),
        lastResponse: { channel: 'web', latestBuild: currentBuild, latestVersion: '1.0.0', minBuild: 0, status: 'up_to_date', notes: null, apkFile: null, downloadUrl: null, checkAfterSec: 21600 }
      }));
    }, [STATE_KEY, build] as const);
    await page.route('**/v1/app/version?*', (route) => route.fulfill({ status: 503 }));
    let hold = true;
    let release!: () => void;
    const offline = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/assets\/(?:UpdateLayer|start)-[^/]+\.js$/, async (route) => {
      if (!hold) return route.continue();
      await offline;
      await route.abort('internetdisconnected');
    });
    const started = page.waitForRequest('**/assets/UpdateLayer-*.js');
    writeVersions({ minBuild: build + 1, latestBuild: build + 1, latestVersion: '99.0.0', minBuildEnforceAt: null });
    const blocked = page.waitForResponse((r) => r.status() === 426 && r.url().includes('/v1/'));
    await page.goto('/phuong-ngu');
    await page.getByRole('searchbox').fill('heo');
    await page.getByRole('listitem').filter({ hasText: 'Con lợn' }).getByRole('button', { name: /Lưu để ôn tập/ }).click();
    await blocked;
    await started;
    const recovery = page.getByRole('alertdialog', { name: 'Cần tải bản cập nhật' });
    await expect(recovery).toBeVisible();
    await expect(page.locator('dialog:modal')).toBeVisible();
    await context.setOffline(true);
    const failed = page.waitForEvent('requestfailed', { predicate: (r) => /\/UpdateLayer-/.test(r.url()) });
    release();
    await failed;
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toBeVisible();
    await context.setOffline(false);
    const reloadApp = recovery.getByRole('button', { name: 'Tải lại ứng dụng' });
    // Kể cả nếu trình duyệt thử tải lại chunk, app vẫn cho phục hồi khi lần thử đó hỏng.
    await expect(reloadApp).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(recovery).toBeVisible();
    hold = false;
    const unavailable = page.waitForResponse((r) => r.url().includes('/v1/app/version') && r.status() === 503);
    await reloadApp.click();
    await unavailable;
    await expect(forced(page)).toBeVisible();
  });

  test('(a) minBuild > build: màn bắt buộc, một nút, không đóng được (đường kiểm phiên bản)', async ({ page }) => {
    writeVersions({ minBuild: build + 1, latestBuild: build + 1, latestVersion: '99.0.0' });
    await page.goto('/');
    const dialog = forced(page);
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByRole('button')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: 'Cập nhật ngay' })).toBeVisible();
    // không có cách đóng: Escape không làm mất màn; phần còn lại của trang bị khóa
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(page.locator('dialog:modal')).toHaveCount(1);
    await page.mouse.click(4, 4); // nền tối không thoát bản bắt buộc
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button')).toBeFocused();
  });

  test('(a2) đường 426 thật: lần kiểm đã "an toàn" trong 30 phút, request /v1 của app bị Gateway chặn ⇒ màn bắt buộc', async ({ page }) => {
    // Lần kiểm lúc mở bị bỏ (đã kiểm <30 phút trước, bản đủ mới) nên chỉ còn 426 từ request thật của app mới làm hiện màn
    await page.addInitScript(
      ([key, b]) => {
        localStorage.setItem(
          key as string,
          JSON.stringify({
            lastCheckAt: Date.now(),
            lastResponse: { channel: 'web', latestBuild: b, latestVersion: '1.0.0', minBuild: 0, status: 'up_to_date', notes: null, apkFile: null, downloadUrl: null, checkAfterSec: 21600 },
            snoozedBuild: 0,
            snoozedUntil: 0
          })
        );
      },
      [STATE_KEY, build]
    );
    writeVersions({ minBuild: build + 1, latestBuild: build + 1, latestVersion: '99.0.0', minBuildEnforceAt: null });
    const blocked = page.waitForResponse((r) => r.status() === 426 && r.url().includes('/v1/'), { timeout: 30_000 });
    await page.goto('/phuong-ngu');
    await page.getByRole('searchbox').fill('heo');
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Con lợn' })
      .getByRole('button', { name: /Lưu để ôn tập/ })
      .click(); // sự kiện vào hàng đợi đồng bộ ⇒ đẩy lên /v1/sync ⇒ 426
    await blocked;
    await expect(forced(page)).toBeVisible({ timeout: 10_000 });
  });

  test('(b) offline + đã biết cần cập nhật: chỉ dải nhỏ, KHÔNG màn chặn; bài đã tải vẫn học được', async ({ page, context }) => {
    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.evaluate(
      ([key, b]) => {
        localStorage.setItem(
          key as string,
          JSON.stringify({
            lastCheckAt: Date.now(),
            lastResponse: {
              channel: 'web',
              latestBuild: (b as number) + 1,
              latestVersion: '99.0.0',
              minBuild: (b as number) + 1,
              status: 'update_required',
              notes: null,
              apkFile: null,
              downloadUrl: null,
              checkAfterSec: 21600
            },
            snoozedBuild: 0,
            snoozedUntil: 0
          })
        );
      },
      [STATE_KEY, build]
    );
    await context.setOffline(true);
    await page.goto('/phat-am');
    await expect(page.getByRole('status').filter({ hasText: 'Cần cập nhật khi có mạng' })).toBeInViewport(); // dải ở đầu trang, không rơi xuống đáy
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Phát âm' })).toBeVisible();
    await context.setOffline(false);
  });

  test('(c) đang ở bài luyện tập: không có màn chặn; về trang chủ thì có', async ({ page }) => {
    writeVersions({ minBuild: build + 1, latestBuild: build + 1, latestVersion: '99.0.0' });
    const checked = page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/app/version' && r.request().method() === 'GET');
    await page.goto('/luyen-tap');
    const response = await checked;
    const requirement = { status: 'update_required', minBuild: build + 1 };
    expect(response.status(), 'Gateway phải trả trạng thái phiên bản, không phải lỗi mạng hay giới hạn e2e').toBe(200);
    expect(await response.json()).toMatchObject(requirement);
    // Phải nhận và lưu yêu cầu thật trước khi khẳng định màn luyện tập không bị chặn.
    await expect
      .poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').lastResponse ?? null, STATE_KEY))
      .toMatchObject(requirement);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await page.getByRole('link', { name: 'Học', exact: true }).click();
    await expect(page).toHaveURL(new URL('/', page.url()).href);
    await expect(forced(page)).toBeVisible({ timeout: 10_000 });
  });

  test('(d) có bản mới: hộp thoại giữ focus, Esc lưu Để sau qua lần tải lại', async ({ page }) => {
    writeVersions({ latestBuild: build + 1000, latestVersion: '99.1.0', notes: { vi: 'Thêm bài đi chợ <b>x</b>', en: 'New market lesson' } });
    await page.goto('/');
    const card = page.getByRole('dialog', { name: 'Có bản mới', exact: true });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText('Thêm bài đi chợ <b>x</b>'); // chữ thuần
    await expect(card).toContainText('99.1.0');
    const primary = card.getByRole('button', { name: 'Cập nhật', exact: true });
    // Chiều cao bố cục: boundingBox đo lúc hộp đang mở (scale) ra số nhỏ hơn thật
    expect(await primary.evaluate((el) => (el as HTMLElement).offsetHeight)).toBeGreaterThanOrEqual(44);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
    const later = card.getByRole('button', { name: 'Để sau' });
    await expect(card.getByRole('heading')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(primary).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(later).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(1500);
    await expect(card).toHaveCount(0);
  });

  test('(e) đang ở bài học: thẻ nhắc mềm không hiện', async ({ page }) => {
    writeVersions({ latestBuild: build + 1000, latestVersion: '99.1.0' });
    const checked = page.waitForResponse((r) => r.url().includes('/v1/app/version'));
    await page.goto('/ghep-cau');
    await checked;
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog', { name: 'Có bản mới', exact: true })).toHaveCount(0);
  });
});
