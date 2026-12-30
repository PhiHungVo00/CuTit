import { expect, test, type Page } from '@playwright/test';
import { readAppVersion } from '../scripts/version.mjs';

/**
 * Phủ hai mục thiếu trong tools/phu-test/app.json trên trình duyệt web:
 * (a) Thông báo chung & thông báo đẩy:
 *     - ServiceBanner: giả lập GET /v1/app/version đúng AppVersionResponseSchema (maintenance + aiPaused).
 *     - NoticeBanner: các khóa becutit.notice (signedOut, accountDeleted, accountLocked), đóng được và không hiện lại.
 *     - AnnouncementPrompt / PushPrompt: chỉ chạy trên app native Android (account/bootstrap.ts chỉ gọi startPushWiring
 *       khi isNativeApp=true; packages/native/src/push.ts cần Capacitor Android + plugin PushSupport + FCM). Trên web
 *       không giả lập androidBridge; chỉ kiểm khe cắm ở /cai-dat/quyen-rieng-tu luôn ẩn và không gọi /v1/push/*.
 * (b) SocialSoonRoute (ban-be-sap-co):
 *     - Đọc SocialRoute.tsx: /tin-nhan/moi/* mới vào SocialSoonRoute; /tin-nhan/moi vào CreateGroupScreen và
 *       /goi/:callId vào FriendCallRoute. Toàn bộ chỉ mở khi VITE_CHAT_ENABLED=true (bản khác chuyển về /ban-be).
 */

const { build, version } = readAppVersion();
const NOTICE_KEY = 'becutit.notice';
const UPDATE_KEY = 'becutit.update';

const versionPayload = (opts: { maintenanceActive: boolean; aiPaused: boolean }) => ({
  channel: 'web' as const,
  latestBuild: build,
  latestVersion: version,
  minBuild: 0,
  status: 'up_to_date' as const,
  notes: null,
  apkFile: null,
  downloadUrl: null,
  checkAfterSec: 21600,
  maintenance: opts.maintenanceActive
    ? {
        message: {
          vi: 'Hệ thống bảo trì 22:00 <b>thuần</b>',
          en: 'Maintenance at 22:00'
        },
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3_600_000).toISOString()
      }
    : null,
  aiPaused: opts.aiPaused
});

/** Gieo becutit.notice đúng một lần cho tab hiện tại để tải lại sau khi đóng không tự gieo lại. */
async function seedNoticeOnce(page: Page, key: string) {
  await page.addInitScript((noticeKey) => {
    if (sessionStorage.getItem('__e2e_notice_seeded')) return;
    sessionStorage.setItem('__e2e_notice_seeded', '1');
    localStorage.setItem('becutit.notice', noticeKey);
  }, key);
}

test.describe('Thông báo dịch vụ (ServiceBanner) từ Gateway', () => {
  test('hiện bảo trì dạng chữ thuần và tạm ngưng AI, đổi vi/en, biến mất khi Gateway tắt', async ({ page }) => {
    let active = true;
    await page.route('**/v1/app/version?*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(versionPayload({ maintenanceActive: active, aiPaused: active }))
      })
    );

    const firstCheck = page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/app/version' && r.status() === 200);
    await page.goto('/');
    await firstCheck;

    const bannerVi = page.getByRole('status').filter({ hasText: 'Tính năng AI đang tạm ngưng' });
    await expect(bannerVi).toBeVisible();
    await expect(bannerVi).toContainText('Hệ thống bảo trì 22:00 <b>thuần</b>');
    await expect(bannerVi.locator('b')).toHaveCount(0);

    // Đổi sang tiếng Anh: nội dung bảo trì và nhãn AI tạm ngưng cập nhật theo ngôn ngữ
    await page.goto('/cai-dat/ngon-ngu');
    await page.getByRole('radio', { name: 'English' }).check();
    const bannerEn = page.getByRole('status').filter({ hasText: 'AI features are temporarily paused' });
    await expect(bannerEn).toBeVisible();
    await expect(bannerEn).toContainText('Maintenance at 22:00');
    await page.getByRole('radio', { name: 'Tiếng Việt' }).check();
    await expect(bannerVi).toBeVisible();

    // Khi máy chủ tắt bảo trì và AI hoạt động lại: xóa mốc cache để scheduler kiểm lại ngay khi tải trang
    active = false;
    await page.evaluate((key) => localStorage.removeItem(key), UPDATE_KEY);
    const secondCheck = page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/app/version' && r.status() === 200);
    await page.reload();
    await secondCheck;
    await expect(page.getByRole('heading', { name: /Chào bạn!|Ngôn ngữ/ }).first()).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Tính năng AI đang tạm ngưng' })).toHaveCount(0);
    await expect(page.getByText('Hệ thống bảo trì 22:00 <b>thuần</b>')).toHaveCount(0);
  });
});

test.describe('Thông báo một lần (NoticeBanner)', () => {
  test('signedOut: hiện cảnh báo, bấm Đã hiểu đóng và không hiện lại sau khi tải lại', async ({ page }) => {
    await seedNoticeOnce(page, 'signedOut');
    await page.goto('/');

    const banner = page.getByRole('alert').filter({
      hasText: 'Phiên đăng nhập đã hết hạn. Dữ liệu trên máy vẫn còn; hãy đăng nhập lại để đồng bộ.'
    });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();

    await banner.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    await expect(banner).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY)).toBeNull();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
    await expect(banner).toHaveCount(0);
  });

  test('signedOut: bấm Đăng nhập đóng thông báo và chuyển tới /dang-nhap', async ({ page }) => {
    await seedNoticeOnce(page, 'signedOut');
    await page.goto('/');

    const banner = page.getByRole('alert').filter({ hasText: 'Phiên đăng nhập đã hết hạn.' });
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/dang-nhap$/);
    await expect(banner).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY)).toBeNull();
  });

  test('accountDeleted: hiện thông báo xóa tài khoản, đóng được và không hiện lại', async ({ page }) => {
    await seedNoticeOnce(page, 'accountDeleted');
    await page.goto('/');

    const banner = page.getByRole('alert').filter({
      hasText: 'Tài khoản đã bị xóa trên thiết bị khác nên dữ liệu học trên máy này cũng đã được xóa. Bạn bắt đầu lại như người mới.'
    });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Đăng nhập', exact: true })).toHaveCount(0);

    await banner.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    await expect(banner).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY)).toBeNull();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
    await expect(banner).toHaveCount(0);
  });

  test('accountLocked: không hiện ở /tai-khoan-bi-khoa; hiện hộp thoại ở trang khác và đóng được bằng Esc hoặc Xem', async ({ page }) => {
    await seedNoticeOnce(page, 'accountLocked');
    await page.goto('/tai-khoan-bi-khoa');
    await expect(page.getByRole('dialog', { name: 'Tài khoản đang bị khóa' })).toHaveCount(0);

    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: 'Tài khoản đang bị khóa' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Bạn vẫn học được trên máy này.');

    // Escape đóng hộp thoại và xóa khóa becutit.notice
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY)).toBeNull();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Chào bạn!' })).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Gieo lại để kiểm nút Xem điều hướng tới /tai-khoan-bi-khoa
    await page.evaluate((k) => localStorage.setItem(k, 'accountLocked'), NOTICE_KEY);
    await page.reload();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Xem', exact: true }).click();
    await expect(page).toHaveURL(/\/tai-khoan-bi-khoa$/);
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY)).toBeNull();
  });
});

test.describe('Khe thông báo đẩy native (AnnouncementPrompt & PushPrompt) trên web', () => {
  test('bản web giữ ẩn khe đồng ý thông báo đẩy ở /cai-dat/quyen-rieng-tu và không gọi /v1/push/*', async ({ page }) => {
    const pushRequests: string[] = [];
    // Đúng hợp đồng AnnouncementPrefResponseSchema (strict) để phòng hờ nếu mã web gọi tới
    await page.route('**/v1/push/preferences*', (route) => {
      pushRequests.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ announcementsOptIn: false, available: true })
      });
    });
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/v1/push/')) pushRequests.push(req.url());
    });

    await page.goto('/cai-dat/quyen-rieng-tu');
    await expect(page.getByRole('heading', { name: 'Quyền riêng tư', exact: true }).first()).toBeVisible();

    const announcementSlot = page.locator('[data-announcement-push="toggle"]');
    const chatPushSlot = page.locator('[data-chat-push="revoke"]');
    await expect(announcementSlot).toHaveCount(1);
    await expect(announcementSlot).toBeHidden();
    await expect(chatPushSlot).toHaveCount(1);
    await expect(chatPushSlot).toBeHidden();
    await expect(page.getByText('Tin tức từ Bé Cu Tít')).toHaveCount(0);
    await expect(page.getByText('Tin nhắn và cuộc gọi')).toHaveCount(0);

    // Chờ việc nền sau lần vẽ đầu để chắc chắn web không nạp pushWiring hay gọi /v1/push/*
    await page.waitForTimeout(1000);
    expect(pushRequests, 'bản web không được gọi /v1/push/*').toEqual([]);
  });
});

test.describe('Màn giữ chỗ Bạn bè (SocialSoonRoute)', () => {
  test('khi bật chat: /tin-nhan/moi/* hiện Sắp có và nút quay về /; /tin-nhan/moi và /goi/:callId không còn là chỗ giữ chỗ', async ({ page }) => {
    test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');

    await page.goto('/tin-nhan/moi/chua-co');
    await expect(page.getByRole('heading', { level: 2, name: 'Sắp có', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Tính năng này đang được hoàn thiện. Bạn vẫn học bình thường nhé.' })).toBeVisible();
    await page.getByRole('link', { name: 'Về trang học', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);

    // Xác nhận đúng hành vi hiện tại của SocialRoute.tsx (hai đường này không còn vào SocialSoonRoute)
    await page.goto('/tin-nhan/moi');
    await expect(page.getByRole('heading', { level: 1, name: 'Tạo nhóm', exact: true })).toBeVisible();
    await expect(page.getByText('Tính năng này đang được hoàn thiện. Bạn vẫn học bình thường nhé.')).toHaveCount(0);

    await page.goto('/goi/00000000-0000-0000-0000-000000000001');
    await expect(page.getByRole('heading', { name: /^(Cuộc gọi|Gọi thoại)$/ }).first()).toBeVisible();
    await expect(page.getByText('Tính năng này đang được hoàn thiện. Bạn vẫn học bình thường nhé.')).toHaveCount(0);
  });

  test('khi tắt chat: /tin-nhan/moi/* chuyển hướng về /ban-be', async ({ page }) => {
    test.skip(process.env.VITE_CHAT_ENABLED === 'true', 'chỉ kiểm chuyển hướng khi bản build tắt chat (VITE_CHAT_ENABLED ≠ true)');

    await page.goto('/tin-nhan/moi/chua-co');
    await expect(page).toHaveURL(/\/ban-be$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Bạn bè', exact: true })).toBeVisible();
    await expect(page.getByText('Tính năng này đang được hoàn thiện. Bạn vẫn học bình thường nhé.')).toHaveCount(0);
  });
});
