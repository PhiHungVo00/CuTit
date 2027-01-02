import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  ADMIN_ORIGIN,
  GW,
  api,
  createGatewayHarness,
  dismissGuide,
  fixture,
  shot,
  totp,
} from './gateway';
import { openNav } from './helpers';

const ENABLED = process.env.E2E_HUONG_DAN === '1';
const GUIDE_OWNER = 'quan.tri.mau';
const STAFF_SAMPLE = 'nhanvien.mau';
const LEARNER_A = 'nguoihoc.mau1';
const LEARNER_B = 'nguoihoc.mau2';
const NEW_LEARNER = 'hocvien.mau';
const GROUP_TITLE = 'Nhóm luyện thanh mẫu';
const GROUP_RENAMED = 'Nhóm giao tiếp Bắc';
const FEEDBACK_TEXT = 'Bài luyện thanh điệu cần thêm ví dụ nghe chậm hơn.';
const BROADCAST_TITLE_VI = 'Bản tin thử cuối tuần';
const BROADCAST_BODY_VI = 'Mời bạn ôn lại bài thanh điệu tuần này.';
const BROADCAST_TITLE_EN = 'Weekend practice reminder';
const BROADCAST_BODY_EN = 'Review this week’s tone exercises.';
const TEMP_UNIT_TITLE = 'Chương nháp để xóa';
const TEMP_UNIT_TITLE_EN = 'Draft unit to delete';
const RESTORE_WORD_ID = 'w1';

const harness = createGatewayHarness('admin-huong-dan-675-');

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

const DEFAULT_VIEWPORT = { width: 1280, height: 800 };
const CAPTURE_MARGIN = 60;

async function clearOverlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.getElementById('hd-overlay')?.remove();
  });
}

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

/**
 * Đăng ký TOTP lần đầu và trả lại `secret` cùng bước đã dùng (-1) để các bước xóa có TOTP
 * dùng ngay mã kế tiếp trong cửa sổ ±1 mà không phải chờ 30 giây.
 */
async function enrollStaffWithSecret(
  page: Page,
  username: string,
  password: string,
  inviteCode: string,
): Promise<{ secret: string; lastStep: number }> {
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(page.getByRole('heading', { name: 'Đăng ký mã 6 số lần đầu' })).toBeVisible();
  await page.getByLabel('Mã mời').fill(inviteCode);
  await page.getByRole('button', { name: 'Tạo mã QR' }).click();
  await expect(page.getByRole('heading', { name: 'Quét mã QR' })).toBeVisible();
  const secret = (await page.locator('code.secret').textContent())!.trim();
  const step = Math.floor(Date.now() / 30_000) - 1;
  await page.getByLabel('Mã 6 số').fill(totp(secret, -1));
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByRole('heading', { name: 'Chép 10 mã dự phòng' })).toBeVisible();
  await expect(page.locator('ul.codes li')).toHaveCount(10);
  await page.getByRole('button', { name: 'Tôi đã lưu' }).click();
  return { secret, lastStep: step };
}

async function nextTotp(state: { secret: string; lastStep: number }): Promise<string> {
  const target = state.lastStep + 1;
  while (Math.floor(Date.now() / 30_000) < target - 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const current = Math.floor(Date.now() / 30_000);
  const chosenStep = Math.max(target, current - 1);
  state.lastStep = chosenStep;
  return totp(state.secret, chosenStep - current);
}

async function seedFeedback(token: string, body: string): Promise<void> {
  const form = new FormData();
  form.append('meta', JSON.stringify({
    kind: 'idea',
    body,
    context: {
      appVersion: '1.0.0',
      build: '1000000',
      platform: 'web',
      osVersion: 'Chrome',
      locale: 'vi',
      route: '/luyen-tap',
      recentRoutes: ['/'],
    },
  }));
  const res = await fetch(`${GW}/v1/feedback`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Không tạo được góp ý mẫu: HTTP ${res.status}`);
}

async function seedChatGroup(
  owner: { accessToken: string; userId: string },
  peer: { accessToken: string; userId: string },
  title: string,
): Promise<string> {
  const users = [
    { user: owner, name: 'Lan Mẫu', handle: 'lanmau01' },
    { user: peer, name: 'Minh Mẫu', handle: 'minhmau02' },
  ];
  for (const { user, name, handle } of users) {
    await fixture('/v1/me/age', 'PUT', { birthYear: 1990 }, user.accessToken);
    await fixture('/v1/friends/profile', 'PUT', { displayName: name }, user.accessToken);
    await fixture('/v1/chat/handle', 'PUT', { handle }, user.accessToken);
  }
  await fixture('/v1/friends/requests', 'POST', { handle: 'minhmau02' }, owner.accessToken);
  const { requests } = await fixture<{ requests: Array<{ id: string }> }>('/v1/friends/requests', 'GET', undefined, peer.accessToken);
  await fixture(`/v1/friends/requests/${requests[0]!.id}/accept`, 'POST', undefined, peer.accessToken);
  const group = await fixture<{ id: string }>(
    '/v1/chat/conversations',
    'POST',
    { title, memberIds: [peer.userId] },
    owner.accessToken,
  );
  const sendRes = await api(
    `/v1/chat/conversations/${group.id}/messages`,
    'POST',
    { clientMsgId: randomUUID(), kind: 'text', body: 'Chào cả nhóm, cùng luyện thanh nhé.' },
    owner.accessToken,
  );
  if (!sendRes.ok) throw new Error(`Không gửi được tin mẫu nhóm: HTTP ${sendRes.status}`);
  return group.id;
}

test.use({ viewport: { width: 1280, height: 800 } });

test.describe('ảnh hướng dẫn các thao tác mới #675', () => {
  test.skip(!ENABLED, 'Đặt E2E_HUONG_DAN=1 để chạy.');

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    harness.init();
    await harness.start();
    await harness.waitForSeeded();
    const register = (username: string) =>
      fixture<{ accessToken: string; userId: string }>('/v1/auth/register', 'POST', { username, password: harness.password });
    const learnerA = await register(LEARNER_A);
    const learnerB = await register(LEARNER_B);
    await seedFeedback(learnerA.accessToken, FEEDBACK_TEXT);
    await seedChatGroup(learnerA, learnerB, GROUP_TITLE);
    await harness.stop();
    harness.grant(GUIDE_OWNER, 'owner');
    harness.grant(STAFF_SAMPLE, 'support');
    await harness.start();
  });

  test.afterAll(async () => {
    await harness.cleanup();
  });

  test('chụp đủ 8 việc quản trị mới của #675 kèm khoanh đỏ và đánh số bước', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    page.setDefaultTimeout(15_000);
    await page.setViewportSize(DEFAULT_VIEWPORT);

    await page.goto(ADMIN_ORIGIN);
    const totpState = await enrollStaffWithSecret(page, GUIDE_OWNER, harness.password, harness.invites.get(GUIDE_OWNER)!);
    await dismissGuide(page);

    const subNav = page.getByRole('navigation', { name: 'Chế độ xem trong trang' });

    // =========================================================================
    // 1. Tạo và xóa tài khoản người học
    // =========================================================================
    await openNav(page, 'Người học', 'Tài khoản');
    const createLearnerBtn = page.getByRole('button', { name: 'Tạo tài khoản người học', exact: true });
    await expect(createLearnerBtn).toBeVisible();
    await captureStep(page, 'hd675-tai-khoan-1-nut-tao', [
      { locator: createLearnerBtn, number: 1, side: 'right' },
    ], false);

    await createLearnerBtn.click();
    const createLearnerDialog = page.getByRole('dialog', { name: 'Tạo tài khoản người học' });
    const newUsernameInput = createLearnerDialog.getByLabel('Tên đăng nhập');
    const newPasswordInput = createLearnerDialog.getByLabel('Mật khẩu ban đầu');
    const submitCreateLearnerBtn = createLearnerDialog.getByRole('button', { name: 'Tạo tài khoản người học', exact: true });
    await newUsernameInput.fill(NEW_LEARNER);
    await newPasswordInput.fill(harness.password);
    await captureStep(page, 'hd675-tai-khoan-2-form-tao', [
      { locator: newUsernameInput, number: 1, side: 'right' },
      { locator: newPasswordInput, number: 2, side: 'right' },
      { locator: submitCreateLearnerBtn, number: 3, side: 'bottom-right' },
    ], false);

    const createdLearnerRes = page.waitForResponse(
      (res) => res.url() === `${GW}/admin/v1/users` && res.request().method() === 'POST',
    );
    await submitCreateLearnerBtn.click();
    expect((await createdLearnerRes).status()).toBe(201);
    const backupBox = createLearnerDialog.getByRole('status');
    await expect(backupBox).toContainText('Mã dự phòng');
    const closeCreateDialogBtn = createLearnerDialog.getByRole('button', { name: 'Đóng chi tiết', exact: true });
    await captureStep(page, 'hd675-tai-khoan-3-ma-du-phong', [
      { locator: backupBox, number: 1, side: 'top-left' },
      { locator: closeCreateDialogBtn, number: 2, side: 'left' },
    ], false);
    await closeCreateDialogBtn.click();
    await expect(createLearnerDialog).toHaveCount(0);

    await page.getByRole('searchbox').fill(NEW_LEARNER);
    await page.getByRole('button', { name: 'Tìm', exact: true }).click();
    const createdLearnerRow = page.getByRole('button', { name: new RegExp(NEW_LEARNER) });
    await expect(createdLearnerRow).toBeVisible();
    await createdLearnerRow.click();
    const learnerDetailDialog = page.getByRole('dialog').last();
    const deleteLearnerBtn = learnerDetailDialog.getByRole('button', { name: 'Xóa tài khoản người học', exact: true });
    await expect(deleteLearnerBtn).toBeVisible();
    await captureStep(page, 'hd675-tai-khoan-4-nut-xoa', [
      { locator: deleteLearnerBtn, number: 1, side: 'right' },
    ]);

    await deleteLearnerBtn.click();
    const deleteLearnerDialog = page.getByRole('dialog', { name: 'Xóa tài khoản người học?' });
    const deleteLearnerTotp = deleteLearnerDialog.getByLabel('Mã 6 số từ ứng dụng xác thực');
    const confirmDeleteLearnerBtn = deleteLearnerDialog.getByRole('button', { name: 'Xóa tài khoản vĩnh viễn', exact: true });
    const cancelDeleteLearnerBtn = deleteLearnerDialog.getByRole('button', { name: 'Hủy', exact: true });
    await deleteLearnerTotp.fill(await nextTotp(totpState));
    await captureStep(page, 'hd675-tai-khoan-5-xac-nhan-xoa', [
      { locator: deleteLearnerTotp, number: 1, side: 'right' },
      { locator: confirmDeleteLearnerBtn, number: 2, side: 'bottom-right' },
      { locator: cancelDeleteLearnerBtn, number: 3, side: 'bottom-left' },
    ], false);

    const deletedLearnerRes = page.waitForResponse(
      (res) => /^\/admin\/v1\/users\/[\da-f-]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'DELETE',
    );
    await confirmDeleteLearnerBtn.click();
    expect((await deletedLearnerRes).status()).toBe(204);
    await expect(page.getByText('Đã xóa tài khoản người học.')).toBeVisible();

    // =========================================================================
    // 2. Nhóm chat: danh sách, đổi tên, xóa
    // =========================================================================
    await openNav(page, 'Người học', 'Nhóm chat');
    const groupRow = page.locator('ul.timeline > li').filter({ hasText: GROUP_TITLE });
    await expect(groupRow).toBeVisible();
    const renameGroupBtn = groupRow.getByRole('button', { name: 'Đổi tên nhóm', exact: true });
    const deleteGroupBtn = groupRow.getByRole('button', { name: 'Xóa nhóm', exact: true });
    await captureStep(page, 'hd675-nhom-chat-1-danh-sach', [
      { locator: groupRow, number: 1, side: 'top-left' },
      { locator: renameGroupBtn, number: 2, side: 'top-left' },
      { locator: deleteGroupBtn, number: 3, side: 'top-right' },
    ], false);

    await renameGroupBtn.click();
    const renameGroupDialog = page.getByRole('dialog', { name: 'Đổi tên nhóm' });
    const groupNameInput = renameGroupDialog.getByLabel('Tên nhóm');
    const saveGroupNameBtn = renameGroupDialog.getByRole('button', { name: 'Lưu tên nhóm', exact: true });
    const cancelRenameBtn = renameGroupDialog.getByRole('button', { name: 'Hủy', exact: true });
    await groupNameInput.fill(GROUP_RENAMED);
    await captureStep(page, 'hd675-nhom-chat-2-doi-ten', [
      { locator: groupNameInput, number: 1, side: 'right' },
      { locator: saveGroupNameBtn, number: 2, side: 'bottom-right' },
      { locator: cancelRenameBtn, number: 3, side: 'bottom-left' },
    ], false);

    const renameRes = page.waitForResponse(
      (res) => /^\/admin\/v1\/chat\/groups\/[\da-f-]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'PATCH',
    );
    await saveGroupNameBtn.click();
    expect((await renameRes).ok()).toBe(true);
    const renamedRow = page.locator('ul.timeline > li').filter({ hasText: GROUP_RENAMED });
    await expect(renamedRow).toBeVisible();

    await renamedRow.getByRole('button', { name: 'Xóa nhóm', exact: true }).click();
    const deleteGroupDialog = page.getByRole('dialog', { name: 'Xóa nhóm chat này?' });
    const confirmDeleteGroupBtn = deleteGroupDialog.getByRole('button', { name: 'Xóa nhóm', exact: true });
    const cancelDeleteGroupBtn = deleteGroupDialog.getByRole('button', { name: 'Hủy', exact: true });
    await captureStep(page, 'hd675-nhom-chat-3-xac-nhan-xoa', [
      { locator: confirmDeleteGroupBtn, number: 1, side: 'bottom-right' },
      { locator: cancelDeleteGroupBtn, number: 2, side: 'bottom-left' },
    ], false);

    const deleteGroupRes = page.waitForResponse(
      (res) => /^\/admin\/v1\/chat\/groups\/[\da-f-]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'DELETE',
    );
    await confirmDeleteGroupBtn.click();
    expect((await deleteGroupRes).ok()).toBe(true);
    await expect(page.getByText('Chưa có nhóm chat đang hoạt động.')).toBeVisible();

    // =========================================================================
    // 3. Chỉnh hạn mức trong Cài đặt
    // =========================================================================
    const settingsResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/admin/v1/settings' && res.request().method() === 'GET',
    );
    await openNav(page, 'Hệ thống', 'Tính năng & giới hạn');
    const settingsPayload = (await (await settingsResPromise).json()) as {
      ceilings: Record<string, number | boolean | undefined>;
    };
    const rawMax = settingsPayload.ceilings.MAX_CHAT_TURNS_PER_DAY;
    const limitKey = typeof rawMax === 'number' && rawMax > 1 ? 'MAX_CHAT_TURNS_PER_DAY' : 'GLOBAL_MAX_TURNS_PER_DAY';
    const limitMax = Number(settingsPayload.ceilings[limitKey] ?? 10);
    const nextLimitValue = String(Math.max(1, Math.min(20, limitMax - 1)));

    const limitInput = page.locator(`#setting-limit-${limitKey}`);
    await expect(limitInput).toBeVisible();
    await limitInput.fill(nextLimitValue);
    await captureStep(page, 'hd675-han-muc-1-chinh-o-nhap', [
      { locator: limitInput, number: 1, side: 'left' },
    ]);

    const saveOneBtn = page.getByRole('button', { name: 'Lưu 1 thay đổi', exact: true });
    const resetSettingsBtn = page.getByRole('button', { name: 'Hoàn tác', exact: true });
    await expect(saveOneBtn).toBeEnabled();
    await captureStep(page, 'hd675-han-muc-2-luu-thay-doi', [
      { locator: resetSettingsBtn, number: 1, side: 'top-left' },
      { locator: saveOneBtn, number: 2, side: 'top-right' },
    ]);

    await saveOneBtn.click();
    const confirmSettingsDialog = page.getByRole('dialog', { name: 'Xác nhận thay đổi?' });
    const changeItem = confirmSettingsDialog.locator('.settings-confirm-list > li').first();
    const confirmSettingsBtn = confirmSettingsDialog.getByRole('button', { name: 'Xác nhận lưu', exact: true });
    const cancelSettingsBtn = confirmSettingsDialog.getByRole('button', { name: 'Hủy', exact: true });
    await captureStep(page, 'hd675-han-muc-3-xac-nhan-luu', [
      { locator: changeItem, number: 1, side: 'top-left' },
      { locator: confirmSettingsBtn, number: 2, side: 'bottom-right' },
      { locator: cancelSettingsBtn, number: 3, side: 'bottom-left' },
    ], false);

    const savedSettingsRes = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/admin/v1/settings' && res.request().method() === 'PUT',
    );
    await confirmSettingsBtn.click();
    expect((await savedSettingsRes).ok()).toBe(true);
    await expect(page.getByText('Đã lưu thay đổi.')).toBeVisible();

    // =========================================================================
    // 4. Xóa nhân viên
    // =========================================================================
    await openNav(page, 'Hệ thống', 'Nhân viên');
    const staffRow = page.locator('li.staff-member').filter({ has: page.getByText(STAFF_SAMPLE, { exact: true }) });
    await expect(staffRow).toBeVisible();
    const deleteStaffBtn = staffRow.getByRole('button', { name: `Xóa ${STAFF_SAMPLE}`, exact: true });
    await captureStep(page, 'hd675-nhan-vien-1-nut-xoa', [
      { locator: staffRow, number: 1, side: 'top-left' },
      { locator: deleteStaffBtn, number: 2, side: 'top-right' },
    ], false);

    await deleteStaffBtn.click();
    const deleteStaffDialog = page.getByRole('dialog', { name: 'Xóa tài khoản nhân viên?' });
    const deleteStaffTotp = deleteStaffDialog.locator('input[name="deleteCode"]');
    const confirmDeleteStaffBtn = deleteStaffDialog.getByRole('button', { name: 'Xóa tài khoản nhân viên', exact: true });
    const cancelDeleteStaffBtn = deleteStaffDialog.locator('form').getByRole('button', { name: 'Hủy', exact: true });
    await deleteStaffTotp.fill(await nextTotp(totpState));
    await captureStep(page, 'hd675-nhan-vien-2-xac-nhan-xoa', [
      { locator: deleteStaffTotp, number: 1, side: 'right' },
      { locator: confirmDeleteStaffBtn, number: 2, side: 'bottom-right' },
      { locator: cancelDeleteStaffBtn, number: 3, side: 'bottom-left' },
    ], false);

    const deletedStaffRes = page.waitForResponse(
      (res) => /^\/admin\/v1\/staff\/[\da-f-]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'DELETE',
    );
    await confirmDeleteStaffBtn.click();
    expect((await deletedStaffRes).ok()).toBe(true);
    await expect(page.getByText('Đã xóa tài khoản nhân viên.')).toBeVisible();
    await expect(staffRow).toHaveCount(0);

    // =========================================================================
    // 5. Xóa góp ý
    // =========================================================================
    await openNav(page, 'Cần xử lý', 'Góp ý');
    const feedbackItem = page.getByRole('button', { name: new RegExp(FEEDBACK_TEXT) });
    await expect(feedbackItem).toBeVisible();
    await feedbackItem.click();
    const feedbackDetailDialog = page.getByRole('dialog').last();
    const deleteFeedbackBtn = feedbackDetailDialog.getByRole('button', { name: 'Xóa góp ý', exact: true });
    await expect(deleteFeedbackBtn).toBeVisible();
    await captureStep(page, 'hd675-gop-y-1-nut-xoa', [
      { locator: deleteFeedbackBtn, number: 1, side: 'right' },
    ]);

    await deleteFeedbackBtn.click();
    const deleteFeedbackDialog = page.getByRole('dialog', { name: 'Xóa góp ý?' });
    const confirmDeleteFeedbackBtn = deleteFeedbackDialog.getByRole('button', { name: 'Xóa góp ý', exact: true });
    const cancelDeleteFeedbackBtn = deleteFeedbackDialog.getByRole('button', { name: 'Hủy', exact: true }).filter({ hasText: 'Hủy' });
    await captureStep(page, 'hd675-gop-y-2-xac-nhan-xoa', [
      { locator: confirmDeleteFeedbackBtn, number: 1, side: 'bottom-right' },
      { locator: cancelDeleteFeedbackBtn, number: 2, side: 'bottom-left' },
    ], false);

    const deletedFeedbackRes = page.waitForResponse(
      (res) => /^\/admin\/v1\/feedback\/[\da-f-]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'DELETE',
    );
    await confirmDeleteFeedbackBtn.click();
    expect((await deletedFeedbackRes).ok()).toBe(true);
    await expect(page.getByText('Đã xóa góp ý và tệp đính kèm.')).toBeVisible();

    // =========================================================================
    // 6. Xóa thông báo nháp
    // =========================================================================
    await openNav(page, 'Người học', 'Thông báo');
    await page.locator('input[name="titleVi"]').fill(BROADCAST_TITLE_VI);
    await page.locator('textarea[name="bodyVi"]').fill(BROADCAST_BODY_VI);
    await page.locator('input[name="titleEn"]').fill(BROADCAST_TITLE_EN);
    await page.locator('textarea[name="bodyEn"]').fill(BROADCAST_BODY_EN);
    const saveBroadcastRes = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/admin/v1/broadcasts' && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    expect((await saveBroadcastRes).status()).toBe(201);

    const broadcastRow = page.locator('.broadcast-item').filter({ hasText: BROADCAST_TITLE_VI });
    await expect(broadcastRow).toBeVisible();
    const deleteBroadcastBtn = broadcastRow.getByRole('button', { name: 'Xóa bản nháp', exact: true });
    await captureStep(page, 'hd675-thong-bao-1-nut-xoa-nhap', [
      { locator: broadcastRow, number: 1, side: 'top-left' },
      { locator: deleteBroadcastBtn, number: 2, side: 'right' },
    ]);

    await deleteBroadcastBtn.click();
    const deleteBroadcastDialog = page.getByRole('dialog', { name: 'Xóa bản nháp thông báo?' });
    const confirmDeleteBroadcastBtn = deleteBroadcastDialog.getByRole('button', { name: 'Xóa bản nháp', exact: true });
    const cancelDeleteBroadcastBtn = deleteBroadcastDialog.getByRole('button', { name: 'Đóng', exact: true }).filter({ hasText: 'Đóng' });
    await captureStep(page, 'hd675-thong-bao-2-xac-nhan-xoa', [
      { locator: confirmDeleteBroadcastBtn, number: 1, side: 'bottom-right' },
      { locator: cancelDeleteBroadcastBtn, number: 2, side: 'bottom-left' },
    ], false);

    const deletedBroadcastRes = page.waitForResponse(
      (res) => /^\/admin\/v1\/broadcasts\/[\da-f-]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'DELETE',
    );
    await confirmDeleteBroadcastBtn.click();
    expect((await deletedBroadcastRes).ok()).toBe(true);
    await expect(page.getByText('Đã xóa bản nháp thông báo.')).toBeVisible();

    // =========================================================================
    // 7. Xóa chương chưa phát hành
    // =========================================================================
    await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
    const createSelect = page.getByRole('combobox', { name: 'Soạn mục mới' });
    await createSelect.selectOption('unit');
    const unitTitleInput = page.getByLabel('Tiêu đề tiếng Việt', { exact: true });
    const unitTitleEnInput = page.getByLabel('Tiêu đề tiếng Anh', { exact: true });
    const unitIconInput = page.getByLabel('Biểu tượng', { exact: true });
    await unitTitleInput.fill(TEMP_UNIT_TITLE);
    await unitTitleEnInput.fill(TEMP_UNIT_TITLE_EN);
    await unitIconInput.fill('📘');
    const detailPanel = page.locator('.content-detail');
    const createUnitDraftBtn = detailPanel.getByRole('button', { name: 'Tạo bản nháp', exact: true });
    await captureStep(page, 'hd675-chuong-1-tao-chuong-nhap', [
      { locator: createSelect, number: 1, side: 'right' },
      { locator: unitTitleInput, number: 2, side: 'right' },
      { locator: createUnitDraftBtn, number: 3, side: 'right' },
    ]);

    const saveUnitRes = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/admin/v1/content/items' && res.request().method() === 'POST',
    );
    await createUnitDraftBtn.click();
    const createdUnit = ((await (await saveUnitRes).json()) as { current: { id: string } }).current;

    await subNav.getByRole('button', { name: 'Lộ trình', exact: true }).click();
    const unlistedUnitBtn = page.getByRole('button', { name: TEMP_UNIT_TITLE, exact: true });
    await expect(unlistedUnitBtn).toBeVisible();
    const deletionCheckPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/admin/v1/content/items/${createdUnit.id}/deletion` && res.request().method() === 'GET',
    );
    await unlistedUnitBtn.click();
    expect((await deletionCheckPromise).status()).toBe(200);

    const deleteUnitBtn = detailPanel.getByRole('button', { name: 'Xóa hẳn chương', exact: true });
    await expect(deleteUnitBtn).toBeVisible();
    await captureStep(page, 'hd675-chuong-2-nut-xoa-chuong', [
      { locator: unlistedUnitBtn, number: 1, side: 'left' },
      { locator: deleteUnitBtn, number: 2, side: 'right' },
    ]);

    await deleteUnitBtn.click();
    const deleteUnitDialog = page.getByRole('dialog', { name: `Xóa hẳn chương “${TEMP_UNIT_TITLE}”?` });
    const confirmDeleteUnitBtn = deleteUnitDialog.getByRole('button', { name: 'Xác nhận xóa hẳn chương', exact: true });
    const cancelDeleteUnitBtn = deleteUnitDialog.getByRole('button', { name: 'Hủy', exact: true });
    await captureStep(page, 'hd675-chuong-3-xac-nhan-xoa', [
      { locator: confirmDeleteUnitBtn, number: 1, side: 'bottom-right' },
      { locator: cancelDeleteUnitBtn, number: 2, side: 'bottom-left' },
    ], false);

    const deletedUnitRes = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/admin/v1/content/items/${createdUnit.id}` && res.request().method() === 'DELETE',
    );
    await confirmDeleteUnitBtn.click();
    expect(await (await deletedUnitRes).json()).toEqual({ removed: true });
    await expect(page.getByText('Đã xóa mục chưa phát hành khỏi kho.')).toBeVisible();

    // =========================================================================
    // 8. Dùng lại mục đã ngừng
    // =========================================================================
    await subNav.getByRole('button', { name: 'Kho học liệu', exact: true }).click();
    const filterBox = page.locator('.content-filter-box');
    await filterBox.getByLabel('Loại nội dung').selectOption('word');
    await filterBox.getByLabel('Tìm nội dung', { exact: true }).fill(RESTORE_WORD_ID);
    const wordCard = page.locator('.content-cards button.item').filter({ has: page.getByText(new RegExp(`^${RESTORE_WORD_ID} · Từ$`)) });
    await expect(wordCard).toBeVisible();
    const wordDeletionPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/admin/v1/content/items/${RESTORE_WORD_ID}/deletion` && res.request().method() === 'GET',
    );
    await wordCard.click();
    expect((await wordDeletionPromise).status()).toBe(200);

    const deprecateBtn = detailPanel.getByRole('button', { name: 'Ngừng dùng', exact: true });
    await expect(deprecateBtn).toBeVisible();
    await captureStep(page, 'hd675-dung-lai-1-ngung-dung', [
      { locator: deprecateBtn, number: 1, side: 'right' },
    ]);

    await deprecateBtn.click();
    const deprecateDialog = page.getByRole('dialog', { name: 'Ngừng dùng mục này?' });
    const deprecateResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/admin/v1/content/items/${RESTORE_WORD_ID}/deprecate` && res.request().method() === 'POST',
    );
    await deprecateDialog.getByRole('button', { name: 'Xác nhận ngừng dùng', exact: true }).click();
    expect((await deprecateResPromise).ok()).toBe(true);

    const deprecatedBadge = detailPanel.locator('.badge').filter({ hasText: /^Đã ngừng dùng$/ });
    const restoreBtn = detailPanel.getByRole('button', { name: 'Dùng lại', exact: true });
    await expect(deprecatedBadge).toBeVisible();
    await expect(restoreBtn).toBeVisible();
    await captureStep(page, 'hd675-dung-lai-2-nut-dung-lai', [
      { locator: deprecatedBadge, number: 1, side: 'right' },
      { locator: restoreBtn, number: 2, side: 'right' },
    ]);

    await restoreBtn.click();
    const restoreDialog = page.getByRole('dialog', { name: 'Dùng lại mục này?' });
    const confirmRestoreBtn = restoreDialog.getByRole('button', { name: 'Xác nhận dùng lại', exact: true });
    const cancelRestoreBtn = restoreDialog.getByRole('button', { name: 'Hủy', exact: true });
    await captureStep(page, 'hd675-dung-lai-3-xac-nhan-dung-lai', [
      { locator: confirmRestoreBtn, number: 1, side: 'bottom-right' },
      { locator: cancelRestoreBtn, number: 2, side: 'bottom-left' },
    ], false);

    const restoreResPromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/admin/v1/content/items/${RESTORE_WORD_ID}/restore` && res.request().method() === 'POST',
    );
    await confirmRestoreBtn.click();
    expect((await restoreResPromise).ok()).toBe(true);
    await expect(page.getByText('Đã đánh dấu dùng lại. Mục sẽ được đưa lại vào bản phát hành tiếp theo.')).toBeVisible();
    await expect(deprecatedBadge).toHaveCount(0);
  });
});
