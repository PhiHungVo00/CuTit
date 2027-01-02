import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN_PORT, GATEWAY_PORT, LEARNER_ORIGIN } from '../playwright.config';
import { openNav } from './helpers';

/**
 * e2e thật cho các màn quản trị chưa có ca riêng: Việc nền, Thông báo hàng loạt, Tiếng đọc,
 * Số liệu (kèm thống kê theo tính năng), Bật/tắt và giới hạn, Nhân viên.
 * Dựng Gateway thật (PGlite + kho tệp tạm) và đăng nhập bằng tài khoản quản trị thật, cùng cách với admin.spec.ts.
 * Mọi bí mật sinh ngẫu nhiên cho lần chạy này rồi bỏ; không in giá trị bí mật.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GATEWAY_DIST = join(ROOT, 'apps/gateway/dist');
const GW = `http://localhost:${GATEWAY_PORT}`;
const ADMIN_ORIGIN = `http://localhost:${ADMIN_PORT}`;
const hex = (n: number) => randomBytes(n).toString('hex');
const PW = `Mk-${hex(8)}-Aa1!`;
const JOBS_OWNER = 'phu.viecnen.thu';
const BROADCAST_OWNER = 'phu.thongbao.thu';
const AUDIO_OWNER = 'phu.amthanh.thu';
const METRICS_OWNER = 'phu.solieu.thu';
const SETTINGS_OWNER = 'phu.caidat.thu';
const STAFF_OWNER = 'phu.nhanvien.thu';
const STAFF_TARGET = 'phu.hotro.thu';
const LEARNER = 'nguoi.hoc.phu';

const env: Record<string, string | undefined> = {
  // Chỉ chuyển biến hệ điều hành cần thiết, tránh dùng DB và dịch vụ của máy chạy test.
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(path|systemroot|systemdrive|temp|tmp|tmpdir)$/i.test(name))),
  NODE_ENV: 'development',
  PORT: String(GATEWAY_PORT),
  AUTH_REQUIRED: 'true',
  ADMIN_API_ENABLED: 'true',
  CHAT_ENABLED: 'true',
  ADMIN_ORIGIN,
  ADMIN_MFA_KEY: hex(32),
  ADMIN_JWT_SECRET: hex(32),
  ADMIN_BLOB_URL_SECRET: hex(32),
  CHAT_BLOB_URL_SECRET: hex(32),
  JWT_SECRET: hex(32),
  AUDIT_IP_SALT: hex(32),
  AUTH_OTP_PEPPER: hex(32),
  AUTH_RATE_LIMIT_PER_MINUTE: '1000',
  AUTH_LOGIN_SLOWDOWN_MS: '0',
  MAIL_PROVIDER: 'none',
  CORS_ORIGIN: LEARNER_ORIGIN
};

let tmp = '';
let gw: ChildProcess | null = null;
const invites = new Map<string, string>();

function startGateway(): Promise<void> {
  gw = spawn(process.execPath, [join(GATEWAY_DIST, 'index.js')], { cwd: tmp, env, stdio: 'ignore' });
  return waitFor(`${GW}/healthz`);
}
async function stopGateway(): Promise<void> {
  const p = gw;
  gw = null;
  if (!p || p.exitCode !== null) return;
  await new Promise<void>((done) => {
    p.once('exit', () => done());
    p.kill();
  });
}
async function waitFor(url: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* chưa lên */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Không lên được: ${url}`);
}

async function fixture<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(GW + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Fixture ${method} ${path}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

/** Tài khoản quản trị riêng: tạo bằng `admin:create`, mật khẩu qua stdin (không bao giờ qua tham số). */
function grant(username: string, role: 'owner' | 'support' | 'editor' | 'reviewer'): void {
  const result = spawnSync(process.execPath, [join(GATEWAY_DIST, 'scripts/admin-cli.js'), 'create', '--username', username, '--role', role, '--password-stdin'], {
    cwd: tmp, env, encoding: 'utf8', timeout: 60_000, input: `${PW}\n`
  });
  const invite = /[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}/.exec(result.stdout ?? '')?.[0];
  if (result.status !== 0 || !invite) throw new Error(`Không cấp được vai trò ${role} qua admin-cli (exit ${result.status})`);
  invites.set(username, invite);
}

/** TOTP RFC 6238 (SHA-1, 30 giây, 6 số) từ chuỗi base32 */
function totp(secret: string): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', key).update(buf).digest();
  const o = h[h.length - 1]! & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}

/** Đăng nhập lần đầu (mã mời → mã QR → mã 6 số → mã dự phòng) rồi bỏ qua gợi ý hướng dẫn nếu có. */
async function signIn(page: Page, username: string): Promise<void> {
  await page.goto(ADMIN_ORIGIN + '/');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PW);
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(page.getByRole('heading', { name: 'Đăng ký mã 6 số lần đầu' })).toBeVisible();
  await page.getByLabel('Mã mời').fill(invites.get(username)!);
  await page.getByRole('button', { name: 'Tạo mã QR' }).click();
  await expect(page.getByRole('heading', { name: 'Quét mã QR' })).toBeVisible();
  const secret = (await page.locator('code.secret').textContent())!.trim();
  await page.getByLabel('Mã 6 số').fill(totp(secret));
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByRole('heading', { name: 'Chép 10 mã dự phòng' })).toBeVisible();
  await page.getByRole('button', { name: 'Tôi đã lưu' }).click();
  const skip = page.getByRole('button', { name: 'Bỏ qua', exact: true });
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function openView(page: Page, section: string, tab: string, sub?: string): Promise<void> {
  await openNav(page, section, tab, sub);
  await expect(page.getByRole('heading', { level: 1, name: tab, exact: true })).toBeVisible();
}

/** Chờ job xem trước nhập liệu kết thúc rồi mới kiểm nội dung (Worker và trình duyệt có nhịp riêng). */
async function requestImportPreview(page: Page): Promise<void> {
  const completed = page.waitForResponse(async (response) => {
    const { origin, pathname } = new URL(response.url());
    if (origin !== GW || response.request().method() !== 'GET' || !/^\/admin\/v1\/content\/import\/[\da-f-]+$/.test(pathname)) return false;
    if (!response.ok()) return true;
    const { status } = await response.json();
    return status !== 'queued' && status !== 'running';
  });
  const [response] = await Promise.all([completed, page.getByRole('button', { name: 'Xem trước', exact: true }).click()]);
  expect(response.ok(), `HTTP ${response.status()} khi đọc job xem trước`).toBe(true);
  const { status, error, detail } = await response.json();
  expect(status, [error, detail].filter(Boolean).join(' · ') || 'Trạng thái job xem trước').toBe('ready');
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  tmp = mkdtempSync(join(tmpdir(), 'admin-e2e-phu-'));
  env.PGLITE_DIR = join(tmp, 'pg');
  env.BLOB_DIR = join(tmp, 'blobs');
  env.BECUTIT_ENV_FILE = join(tmp, 'unused.env');
  await startGateway();
  await fixture('/v1/auth/register', 'POST', { username: LEARNER, password: PW });
  // Gateway development nạp nội dung ban đầu như content:seed. Đợi bản đầu ghi xong trước khi đóng PGlite.
  await waitFor(`${GW}/v1/content/manifest`);
  // PGlite chỉ một tiến trình: dừng Gateway trước khi cho CLI mở DB.
  await stopGateway();
  for (const owner of [JOBS_OWNER, BROADCAST_OWNER, AUDIO_OWNER, METRICS_OWNER, SETTINGS_OWNER, STAFF_OWNER]) grant(owner, 'owner');
  grant(STAFF_TARGET, 'support');
  await startGateway();
});

test.afterAll(async () => {
  await stopGateway();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

test('Việc nền: nhập liệu xem trước tạo việc, lọc theo loại và trạng thái, làm mới', async ({ page }) => {
  await signIn(page, JOBS_OWNER);
  await page.setViewportSize({ width: 1120, height: 780 });

  // Tạo một việc nền thật: xem trước tệp nhập JSON.
  await openNav(page, 'Bài học', 'Soạn', 'Nhập & xuất');
  await page.getByLabel('Tệp nội dung').setInputFiles(join(ROOT, 'apps/gateway/test/fixtures/import/words.json'));
  await requestImportPreview(page);

  await openView(page, 'Hệ thống', 'Lịch sử', 'Việc nền');
  await expect(page.getByRole('heading', { level: 2, name: 'Danh sách việc nền' })).toBeVisible();
  const importRow = page.getByRole('row').filter({ hasText: 'Nhập liệu' });
  await expect(importRow).toHaveCount(1);
  await expect(importRow.getByText('JSON', { exact: true })).toBeVisible();
  await expect(importRow.getByText('Sẵn sàng', { exact: true })).toBeVisible();

  const empty = page.getByText('Không có việc nền nào khớp bộ lọc.');
  await page.getByRole('combobox', { name: /^Loại/ }).selectOption({ label: 'Sinh âm thanh' });
  await expect(empty).toBeVisible();
  await expect(importRow).toHaveCount(0);
  await page.getByRole('combobox', { name: /^Loại/ }).selectOption({ label: 'Nhập liệu' });
  await expect(importRow).toHaveCount(1);

  await page.getByRole('combobox', { name: /^Trạng thái/ }).selectOption({ label: 'Thất bại' });
  await expect(empty).toBeVisible();
  await page.getByRole('combobox', { name: /^Trạng thái/ }).selectOption({ label: 'Sẵn sàng' });
  await expect(importRow).toHaveCount(1);

  await page.getByRole('combobox', { name: /^Loại/ }).selectOption({ label: 'Tất cả' });
  await page.getByRole('combobox', { name: /^Trạng thái/ }).selectOption({ label: 'Tất cả' });
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(importRow).toHaveCount(1);
  await expect(empty).toHaveCount(0);
});

test('Thông báo hàng loạt: soạn nháp, sửa, xem trước, công tắc gửi bị khóa khi chưa có nhà cung cấp push, hủy chiến dịch', async ({ page }) => {
  await signIn(page, BROADCAST_OWNER);
  await openView(page, 'Người học', 'Thông báo');
  await expect(page.getByRole('heading', { level: 2, name: 'Số liệu gộp' })).toBeVisible();
  await expect(page.getByText('Chưa có thông báo hàng loạt nào.')).toBeVisible();
  // Gateway thử không cấu hình nhà cung cấp push.
  await expect(page.getByText('Chưa cấu hình nhà cung cấp push', { exact: false })).toBeVisible();
  await expect(page.getByText('Thiết bị tự bật (VI / EN):')).toBeVisible();

  await expect(page.getByRole('heading', { level: 3, name: 'Soạn thông báo mới' })).toBeVisible();
  await page.getByLabel(/^Tiêu đề tiếng Việt/).fill('Bài mới tuần này');
  await page.getByLabel(/^Nội dung tiếng Việt/).fill('Vào học bài chào hỏi nhé.');
  await page.getByLabel(/^Tiêu đề tiếng Anh/).fill('New lesson this week');
  await page.getByLabel(/^Nội dung tiếng Anh/).fill('Come and learn greetings.');
  await page.getByLabel('Màn mở khi chạm').selectOption({ label: 'Luyện tập' });
  await page.getByLabel('Đối tượng ngôn ngữ').selectOption({ label: 'Chỉ Tiếng Việt' });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByText('Đã lưu thay đổi.')).toBeVisible();

  const item = page.locator('.broadcast-item').filter({ hasText: 'Bài mới tuần này' });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Nháp');
  await expect(item).toContainText('Luyện tập');
  await expect(item).toContainText('VI');

  // Sau khi lưu, form chuyển sang chế độ sửa bản nháp.
  await expect(page.getByRole('heading', { level: 3, name: 'Sửa bản nháp' })).toBeVisible();
  await page.getByLabel(/^Tiêu đề tiếng Việt/).fill('Bài mới tuần này (đã sửa)');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.locator('.broadcast-item').filter({ hasText: 'Bài mới tuần này (đã sửa)' })).toHaveCount(1);
  await expect(page.locator('.broadcast-item')).toHaveCount(1);

  const edited = page.locator('.broadcast-item').filter({ hasText: 'đã sửa' });
  await edited.getByRole('button', { name: 'Xem trước', exact: true }).click();
  await expect(page.getByText('Số thiết bị ước tính đủ điều kiện:')).toBeVisible();
  await expect(page.getByText('Bài mới tuần này (đã sửa)', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('New lesson this week', { exact: true })).toBeVisible();
  // Chưa có nhà cung cấp push ⇒ không được gửi hay hẹn giờ.
  await expect(page.getByRole('button', { name: 'Xác nhận gửi / hẹn giờ…' })).toBeDisabled();

  await edited.getByRole('button', { name: 'Hủy chiến dịch', exact: true }).click();
  const cancelDialog = page.getByRole('dialog', { name: 'Hủy chiến dịch này?' });
  await expect(cancelDialog).toBeVisible();
  await cancelDialog.getByRole('button', { name: 'Xác nhận hủy', exact: true }).click();
  await expect(page.getByText('Đã hủy chiến dịch.')).toBeVisible();
  await expect(edited).toContainText('Đã hủy');
  await expect(edited.getByRole('button', { name: 'Hủy chiến dịch' })).toHaveCount(0);
  await expect(edited.getByRole('button', { name: 'Xem trước' })).toHaveCount(0);

  // Mọi thao tác được ghi vào nhật ký quản trị.
  await openView(page, 'Hệ thống', 'Lịch sử', 'Nhật ký');
  await expect(page.getByRole('heading', { level: 3, name: 'Tạo nháp thông báo hàng loạt' }).first()).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Hủy thông báo hàng loạt' }).first()).toBeVisible();
});

test('Tiếng đọc: bảng độ phủ theo miền, đổi chương, chuyển sang hàng chờ nghe duyệt', async ({ page }) => {
  await signIn(page, AUDIO_OWNER);
  await page.setViewportSize({ width: 1120, height: 780 });
  await openNav(page, 'Bài học', 'Soạn', 'Tiếng còn thiếu');
  await expect(page.getByRole('heading', { level: 1, name: 'Soạn', exact: true })).toBeVisible();

  await expect(page.getByRole('heading', { level: 2, name: 'Độ phủ' })).toBeVisible();
  const unit = page.locator('.audio-overview-unit select');
  await expect(unit).toBeVisible();
  const table = page.getByRole('table', { name: 'Số mục có tiếng / số mục cần tiếng' });
  await expect(table).toBeVisible();
  for (const dialect of ['Miền Bắc', 'Miền Trung', 'Miền Nam']) {
    await expect(table.getByRole('columnheader', { name: dialect })).toBeVisible();
  }
  const cells = await table.locator('tbody td').allTextContents();
  expect(cells.length).toBeGreaterThan(0);
  expect(cells.every((cell) => /^(\d+ \/ \d+|—)$/.test(cell.trim()))).toBe(true);
  await expect(page.getByRole('heading', { level: 3, name: 'Tiếng còn thiếu' })).toBeVisible();

  const unitCount = await unit.locator('option').count();
  expect(unitCount).toBeGreaterThan(0);
  if (unitCount > 1) {
    const second = await unit.locator('option').nth(1).getAttribute('value');
    await unit.selectOption(second!);
    await expect(unit).toHaveValue(second!);
    await expect(table).toBeVisible();
  }

  await openNav(page, 'Bài học', 'Duyệt', 'Tiếng đọc chờ nghe');
  await expect(page.getByRole('heading', { level: 1, name: 'Duyệt', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Tiếng đọc chờ nghe', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 2, name: 'Chờ nghe duyệt' })).toBeVisible();
  await expect(page.getByText('Không có bản ghi chờ duyệt.').or(page.locator('.audio-row').first())).toBeVisible();

  await openNav(page, 'Bài học', 'Soạn', 'Tiếng còn thiếu');
  await expect(page.getByRole('heading', { level: 2, name: 'Độ phủ' })).toBeVisible();
  await expect(table).toBeVisible();
});

test('Số liệu: số liệu vận hành, sức khỏe dịch vụ, thống kê theo tính năng và làm mới', async ({ page }) => {
  await signIn(page, METRICS_OWNER);
  await page.setViewportSize({ width: 1120, height: 780 });
  await openView(page, 'Tổng quan', 'Số liệu');

  await expect(page.getByRole('heading', { level: 2, name: 'Số liệu vận hành' })).toBeVisible();
  await expect(page.getByText(/^Cập nhật lúc /)).toBeVisible();
  await expect(page.locator('.ops-kpi').filter({ hasText: 'Tổng người dùng' })).toContainText(/[1-9]/);
  const usersBlock = page.getByRole('region', { name: 'Người dùng', exact: true });
  await expect(usersBlock.locator('dt', { hasText: 'Tổng số' }).locator('xpath=following-sibling::dd[1]')).toHaveText(/^[1-9]/);

  const health = page.getByRole('region', { name: 'Sức khỏe dịch vụ' });
  await expect(health.getByText('Hoạt động', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('heading', { level: 3, name: 'Tính năng' })).toBeVisible();

  // Thống kê theo tính năng (StatsSection)
  const stats = page.getByRole('region', { name: 'Số liệu theo tính năng' });
  await expect(stats).toBeVisible();
  for (const block of ['Xếp lớp', 'Chăm chỉ, thách đấu và sự kiện', 'Dung lượng kho đã dùng / trần', 'Phiên đăng nhập còn hiệu lực']) {
    await expect(stats.getByRole('heading', { level: 3, name: block })).toBeVisible();
  }
  const sessions = stats.getByRole('region', { name: 'Phiên đăng nhập còn hiệu lực' });
  await expect(sessions.locator('dt', { hasText: 'Tổng số phiên' }).locator('xpath=following-sibling::dd[1]')).toHaveText(/^[1-9]/);
  await expect(stats.getByText('Lượt bắt đầu')).toBeVisible();
  await expect(stats.getByText('Chưa đo được').or(stats.getByText(/ B \/ /)).first()).toBeVisible();

  // Đổi ngôn ngữ không gọi lại API và không làm mất khối thống kê.
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Metrics', exact: true })).toBeVisible();
  await expect(stats).toHaveCount(0);
  await page.getByRole('button', { name: 'Tiếng Việt', exact: true }).click();
  await expect(stats).toBeVisible();

  const refreshed = page.waitForResponse((r) => r.url() === `${GW}/admin/v1/metrics` && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  expect((await refreshed).ok()).toBe(true);
  await expect(page.getByText(/^Cập nhật lúc /)).toBeVisible();
  await expect(stats).toBeVisible();
});

test('Bật/tắt và giới hạn: xem trạng thái nhà cung cấp, đặt thông báo bảo trì có xác nhận rồi xóa', async ({ page }) => {
  await signIn(page, SETTINGS_OWNER);
  await page.setViewportSize({ width: 1120, height: 900 });
  await openView(page, 'Hệ thống', 'Tính năng & giới hạn');

  await expect(page.getByRole('heading', { level: 2, name: 'Tính năng & giới hạn' })).toBeVisible();
  const tablist = page.getByRole('tablist', { name: 'Nhóm tính năng' });
  for (const label of ['AI', 'Bạn bè & chat', 'Gọi', 'Tài khoản, thư & thông báo']) {
    await expect(tablist.getByRole('tab', { name: label })).toBeVisible();
  }
  await expect(page.getByRole('searchbox', { name: 'Tìm tính năng hoặc hạn mức' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lưu thay đổi', exact: true })).toBeDisabled();

  await openView(page, 'Hệ thống', 'Bảo trì & cập nhật');
  await expect(page.getByRole('heading', { level: 2, name: 'Bảo trì & cập nhật' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dịch vụ đã cấu hình' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Ép cập nhật ứng dụng' })).toBeVisible();
  const saveIdle = page.getByRole('button', { name: 'Lưu thay đổi', exact: true });
  const saveOne = page.getByRole('button', { name: 'Lưu 1 thay đổi', exact: true });
  await expect(saveIdle).toBeDisabled();

  const maintenance = page.getByRole('region', { name: 'Thông báo bảo trì' });
  await maintenance.getByLabel('Nội dung tiếng Việt').fill('Bảo trì thử nghiệm.');
  await maintenance.getByLabel('Nội dung tiếng Anh').fill('Test maintenance.');
  await maintenance.getByLabel('Bắt đầu').fill('2035-01-01T10:00');
  await maintenance.getByLabel('Kết thúc').fill('2035-01-01T11:00');
  await maintenance.getByRole('switch', { name: 'Bật thông báo bảo trì' }).check();
  await expect(saveOne).toBeEnabled();

  await saveOne.click();
  const dialog = page.getByRole('dialog', { name: 'Xác nhận thay đổi?' });
  await expect(dialog.getByText('Thông báo bảo trì', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(saveOne).toBeEnabled();

  await saveOne.click();
  await dialog.getByRole('button', { name: 'Xác nhận lưu', exact: true }).click();
  await expect(page.getByText('Đã lưu thay đổi.')).toBeVisible();
  await expect(saveIdle).toBeDisabled();

  // Tải lại từ Gateway: giá trị đã được lưu thật.
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(maintenance.getByLabel('Nội dung tiếng Việt')).toHaveValue('Bảo trì thử nghiệm.');
  await expect(maintenance.getByRole('switch', { name: 'Bật thông báo bảo trì' })).toBeChecked();

  // Dọn lại để không để lại thông báo bảo trì.
  await maintenance.getByRole('button', { name: 'Xóa thông báo bảo trì' }).click();
  await expect(saveOne).toBeEnabled();
  await saveOne.click();
  await dialog.getByRole('button', { name: 'Xác nhận lưu', exact: true }).click();
  await expect(page.getByText('Đã lưu thay đổi.')).toBeVisible();
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(maintenance.getByLabel('Nội dung tiếng Việt')).toHaveValue('');
  await expect(maintenance.getByRole('switch', { name: 'Bật thông báo bảo trì' })).not.toBeChecked();

  await openView(page, 'Hệ thống', 'Lịch sử', 'Nhật ký');
  await expect(page.getByRole('heading', { level: 3, name: 'Cập nhật bật/tắt và giới hạn' }).first()).toBeVisible();
});

test('Nhân viên: danh sách vai trò và TOTP, mở phần quản lý, mở form thêm rồi hủy', async ({ page }) => {
  await signIn(page, STAFF_OWNER);
  await page.setViewportSize({ width: 1120, height: 900 });
  await openView(page, 'Hệ thống', 'Nhân viên');

  const self = page.locator('li.staff-member').filter({ hasText: STAFF_OWNER });
  await expect(self).toContainText('Bạn');
  await expect(self).toContainText('Chủ quản trị');
  await expect(self).toContainText('Đã đăng ký TOTP');
  const target = page.locator('li.staff-member').filter({ hasText: STAFF_TARGET });
  await expect(target).toContainText('Hỗ trợ');
  await expect(target).toContainText('Đang bật');
  await expect(target).toContainText('Chưa đăng ký TOTP');
  await expect(page.locator('li.staff-member')).toHaveCount(7);

  await page.getByRole('button', { name: `Quản lý ${STAFF_TARGET}` }).click();
  await expect(page.getByRole('heading', { level: 2, name: STAFF_TARGET })).toBeVisible();
  const action = page.getByRole('combobox', { name: /^Thao tác/ });
  for (const option of ['Cấp vai trò', 'Thu vai trò', 'Tắt tài khoản', 'Đổi mật khẩu', 'Đặt lại TOTP']) {
    await expect(action.locator('option', { hasText: option })).toHaveCount(1);
  }
  await action.selectOption({ label: 'Đổi mật khẩu' });
  await expect(page.getByLabel('Mật khẩu mới')).toBeVisible();
  await page.getByLabel('Mã TOTP 6 số của bạn').fill('12345');
  // Mã chưa đủ 6 số: trình duyệt chặn gửi, danh sách và dữ liệu không đổi.
  await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: STAFF_TARGET })).toBeVisible();
  await page.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(target).toBeVisible();

  await page.getByRole('button', { name: 'Thêm nhân viên', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Thêm nhân viên' })).toBeVisible();
  await expect(page.getByLabel('Tên đăng nhập')).toBeVisible();
  await expect(page.getByRole('combobox', { name: /^Vai trò/ })).toBeVisible();
  await page.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(page.locator('li.staff-member')).toHaveCount(7);
});
