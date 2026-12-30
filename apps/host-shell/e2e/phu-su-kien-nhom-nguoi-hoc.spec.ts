import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { GATEWAY_PORT } from '../playwright.config';
import { WELCOME_SEEN_STATE } from './welcome-state';

/**
 * e2e phía người học cho "Sự kiện nhóm" và "chia sẻ tên trong sự kiện".
 * Chạy Gateway thật riêng với PGlite tạm trên đĩa để admin-cli tạo tài khoản quản trị (editor/reviewer),
 * sau đó gọi API quản trị thật để soạn/gửi duyệt/duyệt/phát hành và định tuyến request từ trình duyệt
 * sang Gateway riêng này (không ghi DB của server nền).
 */
const eventsOn = process.env.VITE_PRIVATE_EVENTS_ENABLED === 'true';
const sharingOn = eventsOn && process.env.VITE_CHAT_ENABLED === 'true' &&
  process.env.VITE_PRIVATE_EVENT_SHARING_ENABLED === 'true';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GATEWAY_DIST = join(ROOT, 'apps/gateway/dist');
const LEARNER_PASSWORD = 'mat-khau-e2e-9x';
const hex = (n: number) => randomBytes(n).toString('hex');
const ADMIN_PASSWORD = `Mk-${hex(8)}-Aa1!`;
const EDITOR = 'bien.tap.sk';
const REVIEWER = 'duyet.bai.sk';
const EVENT_TITLE = 'Ôn từ tối cuối tuần';

const region = (page: Page) => page.getByRole('region', { name: 'Sự kiện nhóm' });

type EventQuestion = { prompt: string; options: string[]; correct: number };
type AdminEvent = { id: string; state: string; questions: EventQuestion[] };
type LearnerSession = {
  page: Page;
  context: BrowserContext;
  handle: string;
  userId: string;
  accessToken: string;
};

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Không lấy được cổng trống cho Gateway thử.')));
        return;
      }
      const { port } = address;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

async function waitFor(url: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* chưa lên */
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`Không lên được: ${url}`);
}

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

function createGatewayEnv(port: number, tmpDir: string, corsOrigin: string): Record<string, string | undefined> {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(path|systemroot|systemdrive|temp|tmp|tmpdir)$/i.test(name))),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(port),
    PGLITE_DIR: join(tmpDir, 'pg'),
    BLOB_DIR: join(tmpDir, 'blobs'),
    BECUTIT_ENV_FILE: join(tmpDir, 'unused.env'),
    AUTH_REQUIRED: 'true',
    ADMIN_API_ENABLED: 'true',
    CHAT_ENABLED: 'true',
    PRIVATE_EVENTS_ENABLED: 'true',
    PRIVATE_EVENT_SHARING_ENABLED: sharingOn ? 'true' : 'false',
    ADMIN_ORIGIN: 'http://127.0.0.1:5199',
    ADMIN_MFA_KEY: hex(32),
    ADMIN_JWT_SECRET: hex(32),
    ADMIN_BLOB_URL_SECRET: hex(32),
    CHAT_BLOB_URL_SECRET: hex(32),
    JWT_SECRET: hex(32),
    AUDIT_IP_SALT: hex(32),
    AUTH_OTP_PEPPER: hex(32),
    AUTH_RATE_LIMIT_PER_MINUTE: '1000',
    AUTH_LOGIN_SLOWDOWN_MS: '0',
    RATE_LIMIT_PER_MINUTE: '1000',
    WS_RATE_LIMIT_PER_MINUTE: '1000',
    MAIL_PROVIDER: 'none',
    TTS_PROVIDER: 'none',
    CONTENT_TTS_PROVIDER: 'none',
    CONTENT_AI_IMPORT_ENABLED: 'false',
    CORS_ORIGIN: corsOrigin
  };
}

function createAdminAccount(tmpDir: string, env: Record<string, string | undefined>, username: string, role: 'editor' | 'reviewer'): string {
  const result = spawnSync(
    process.execPath,
    [join(GATEWAY_DIST, 'scripts/admin-cli.js'), 'create', '--username', username, '--role', role, '--password-stdin'],
    { cwd: tmpDir, env, encoding: 'utf8', timeout: 60_000, input: `${ADMIN_PASSWORD}\n` }
  );
  const invite = /[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}/.exec(result.stdout ?? '')?.[0];
  if (result.status !== 0 || !invite) {
    throw new Error(`Không tạo được tài khoản quản trị ${role} qua admin-cli (exit ${result.status})`);
  }
  return invite;
}

async function gwRequest<T>(gwOrigin: string, path: string, method: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(`${gwOrigin}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  expect(response.ok, `${method} ${path}: HTTP ${response.status} ${text}`).toBe(true);
  return response.status === 204 ? (undefined as T) : (JSON.parse(text) as T);
}

async function enrollAdmin(gwOrigin: string, username: string, inviteCode: string): Promise<string> {
  const login = await gwRequest<{ ticket: string; next: string }>(
    gwOrigin, '/admin/v1/auth/login', 'POST', undefined, { username, password: ADMIN_PASSWORD }
  );
  expect(login.next).toBe('enroll');
  const enroll = await gwRequest<{ secret: string }>(
    gwOrigin, '/admin/v1/auth/totp/enroll', 'POST', undefined, { ticket: login.ticket, inviteCode }
  );
  const confirmed = await gwRequest<{ accessToken: string }>(
    gwOrigin, '/admin/v1/auth/totp/confirm', 'POST', undefined, { ticket: login.ticket, code: totp(enroll.secret) }
  );
  return confirmed.accessToken;
}

async function proxyToGateway(context: BrowserContext, targetOrigin: string): Promise<void> {
  const pattern = new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${GATEWAY_PORT}/`);
  await context.route(pattern, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${targetOrigin}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
}

async function createLearner(
  browser: Browser,
  baseURL: string | undefined,
  gwOrigin: string,
  displayName: string
): Promise<LearnerSession> {
  const handle = `nhom.${randomBytes(5).toString('hex')}`;
  const registered = await gwRequest<{ accessToken: string; userId: string }>(
    gwOrigin, '/v1/auth/register', 'POST', undefined, { username: handle, password: LEARNER_PASSWORD }
  );
  await gwRequest(gwOrigin, '/v1/friends/profile', 'PUT', registered.accessToken, { displayName });
  await gwRequest(gwOrigin, '/v1/chat/handle', 'PUT', registered.accessToken, { handle });
  const context = await browser.newContext({ storageState: WELCOME_SEEN_STATE, baseURL, locale: 'vi-VN' });
  try {
    await proxyToGateway(context, gwOrigin);
    const page = await context.newPage();
    await page.goto('/dang-nhap');
    await page.getByLabel('Tên đăng nhập').fill(handle);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(LEARNER_PASSWORD);
    await page.locator('form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/ho-so$/);
    return { page, context, handle, userId: registered.userId, accessToken: registered.accessToken };
  } catch (error) {
    await context.unrouteAll({ behavior: 'wait' }).catch(() => undefined);
    await context.close();
    throw error;
  }
}

async function connectAsGroup(gwOrigin: string, owner: LearnerSession, member: LearnerSession): Promise<void> {
  await gwRequest(gwOrigin, '/v1/friends/requests', 'POST', owner.accessToken, { handle: member.handle });
  const { requests } = await gwRequest<{ requests: { id: string }[] }>(
    gwOrigin, '/v1/friends/requests', 'GET', member.accessToken
  );
  expect(requests).toHaveLength(1);
  await gwRequest(gwOrigin, `/v1/friends/requests/${requests[0].id}/accept`, 'POST', member.accessToken);
  await gwRequest(gwOrigin, '/v1/chat/conversations', 'POST', owner.accessToken, {
    title: 'Nhóm sự kiện thử',
    memberIds: [member.userId]
  });
}

async function noHorizontalOverflow(page: Page, locator?: ReturnType<Page['locator']>): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (locator) {
    expect(await locator.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
}

async function sleepUntil(timestampMs: number): Promise<void> {
  const waitMs = timestampMs - Date.now();
  if (waitMs > 0) await new Promise((done) => setTimeout(done, waitMs));
}

async function closeLearner(learner: LearnerSession | null): Promise<void> {
  if (!learner) return;
  try {
    await learner.context.unrouteAll({ behavior: 'wait' }).catch(() => undefined);
  } finally {
    await learner.context.close();
  }
}

test('Sự kiện nhóm người học: quản trị phát hành, tham gia, xem bảng điểm, chia sẻ tên và rút', async ({ browser, baseURL }, info) => {
  test.skip(!eventsOn, 'cần VITE_PRIVATE_EVENTS_ENABLED=true');
  test.skip(info.project.name !== 'pixel-7', 'hai hồ sơ người học trong cùng một ca trên pixel-7');
  test.setTimeout(180_000);

  const tmpDir = mkdtempSync(join(tmpdir(), 'cutit-e2e-events-'));
  const port = await freePort();
  const gwOrigin = `http://127.0.0.1:${port}`;
  const appOrigin = new URL(baseURL ?? WELCOME_SEEN_STATE.origins[0].origin).origin;
  const env = createGatewayEnv(port, tmpDir, appOrigin);

  let gw: ChildProcess | null = null;
  let lan: LearnerSession | null = null;
  let mai: LearnerSession | null = null;

  const startGateway = async () => {
    gw = spawn(process.execPath, [join(GATEWAY_DIST, 'index.js')], { cwd: tmpDir, env, stdio: 'ignore' });
    await waitFor(`${gwOrigin}/healthz`);
  };
  const stopGateway = async () => {
    const child = gw;
    gw = null;
    if (!child || child.exitCode !== null) return;
    await new Promise<void>((done) => {
      child.once('exit', () => done());
      child.kill();
    });
  };

  try {
    // Khởi động lần đầu để Gateway tự nạp + phát hành nội dung v1, sau đó dừng để admin-cli ghi DB.
    await startGateway();
    await waitFor(`${gwOrigin}/v1/content/manifest`);
    await stopGateway();

    const editorInvite = createAdminAccount(tmpDir, env, EDITOR, 'editor');
    const reviewerInvite = createAdminAccount(tmpDir, env, REVIEWER, 'reviewer');
    await startGateway();

    const editorToken = await enrollAdmin(gwOrigin, EDITOR, editorInvite);
    const reviewerToken = await enrollAdmin(gwOrigin, REVIEWER, reviewerInvite);

    lan = await createLearner(browser, baseURL, gwOrigin, 'Lan');
    mai = await createLearner(browser, baseURL, gwOrigin, 'Mai');
    await connectAsGroup(gwOrigin, lan, mai);

    // Làm nóng màn Bạn bè để chunk lười tải sẵn trước khi mở lịch sự kiện ngắn.
    await lan.page.setViewportSize({ width: 390, height: 844 });
    await lan.page.goto('/ban-be');
    await expect(lan.page.getByRole('region', { name: 'Bạn và Mai' })).toBeVisible();

    const staffList = await gwRequest<{ version: number | null }>(gwOrigin, '/admin/v1/private-events', 'GET', editorToken);
    expect(staffList.version).toBeGreaterThan(0);

    const startsAtMs = Date.now() + 12_000;
    // Đủ rộng để máy CI chậm vẫn trả lời xong 5 câu trên giao diện.
    const endsAtMs = startsAtMs + 45_000;
    const created = await gwRequest<AdminEvent>(gwOrigin, '/admin/v1/private-events', 'POST', editorToken, {
      title: EVENT_TITLE,
      version: staffList.version,
      startsAt: new Date(startsAtMs).toISOString(),
      endsAt: new Date(endsAtMs).toISOString()
    });
    expect(created.state).toBe('draft');
    expect(created.questions).toHaveLength(5);

    const submitted = await gwRequest<AdminEvent>(
      gwOrigin, `/admin/v1/private-events/${created.id}`, 'POST', editorToken, { action: 'submit' }
    );
    expect(submitted.state).toBe('pending');
    const approved = await gwRequest<AdminEvent>(
      gwOrigin, `/admin/v1/private-events/${created.id}`, 'POST', reviewerToken, { action: 'approve' }
    );
    expect(approved.state).toBe('approved');
    const published = await gwRequest<AdminEvent>(
      gwOrigin, `/admin/v1/private-events/${created.id}`, 'POST', reviewerToken, { action: 'publish' }
    );
    expect(published.state).toBe('scheduled');

    // Mai tham gia qua API ngay sau khi phát hành; Lan thao tác thật trên giao diện.
    await gwRequest(gwOrigin, `/v1/private-events/${created.id}`, 'POST', mai.accessToken, {
      action: 'join',
      consent: true
    });

    await lan.page.reload();
    const card = region(lan.page);
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { level: 3, name: EVENT_TITLE, exact: true })).toBeVisible();

    const joinButton = card.getByRole('button', { name: 'Tham gia', exact: true });
    await expect(joinButton).toBeDisabled();
    await card.getByRole('checkbox').check();
    await expect(joinButton).toBeEnabled();
    await joinButton.click();

    if (Date.now() < startsAtMs - 1_000) {
      await expect(card.getByText('Đã tham gia. Chờ giờ mở đề.', { exact: true })).toBeVisible();
    }

    // Chờ giờ mở đề: Mai nộp 5/5 qua API, Lan trả lời đúng 3/5 trên giao diện.
    await sleepUntil(startsAtMs + 400);
    await gwRequest(gwOrigin, `/v1/private-events/${created.id}`, 'POST', mai.accessToken, {
      action: 'submit',
      answers: created.questions.map((q) => q.correct)
    });

    const firstPrompt = card.getByRole('heading', { level: 3, name: created.questions[0].prompt, exact: true });
    if (!(await firstPrompt.isVisible().catch(() => false))) {
      await card.getByRole('button', { name: 'Cập nhật', exact: true }).click();
    }
    await expect(firstPrompt).toBeVisible({ timeout: 10_000 });

    for (let i = 0; i < 5; i++) {
      const q = created.questions[i];
      await expect(card.getByText(`Câu ${i + 1}/5 · Chọn nghĩa tiếng Anh`, { exact: true })).toBeVisible();
      await expect(card.getByRole('heading', { level: 3, name: q.prompt, exact: true })).toBeVisible();
      const radios = card.getByRole('radio');
      await expect(radios).toHaveCount(4);
      const chosen = i < 3 ? q.correct : (q.correct + 1) % 4;
      await radios.nth(chosen).check();
      await card.getByRole('button', { name: i === 4 ? 'Nộp bài' : 'Câu tiếp', exact: true }).click();
    }

    await expect(card.getByText('Đã nộp. Đợi kết thúc để xem điểm.', { exact: true })).toBeVisible();
    await noHorizontalOverflow(lan.page, card);

    // Chờ kết thúc sự kiện để xem bảng điểm thật.
    await sleepUntil(endsAtMs + 500);
    const boardHeading = sharingOn ? 'Bảng điểm' : 'Bảng điểm nhóm';
    const board = card.getByRole('list', { name: boardHeading });
    if (!(await board.isVisible().catch(() => false))) {
      await card.getByRole('button', { name: 'Cập nhật', exact: true }).click();
    }
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeVisible({ timeout: 15_000 });

    const rows = board.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    // Trước khi chia sẻ tên, Mai chỉ hiện dưới dạng bí danh 8 ký tự hex.
    await expect(rows.nth(0).locator('bdi')).toHaveText(/^Bạn chơi [0-9a-f]{8}$/);
    await expect(rows.nth(0).getByText('5/5', { exact: true })).toBeVisible();
    await expect(rows.nth(0)).not.toHaveAttribute('aria-current', 'true');
    await expect(rows.nth(1).locator('bdi')).toHaveText('Bạn');
    await expect(rows.nth(1).getByText('3/5', { exact: true })).toBeVisible();
    await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(board.getByText('Mai', { exact: true })).toHaveCount(0);
    await noHorizontalOverflow(lan.page, card);

    if (sharingOn) {
      await mai.page.setViewportSize({ width: 390, height: 844 });
      await mai.page.goto('/cai-dat/quyen-rieng-tu?muc=bang-diem');
      await expect(mai.page.getByRole('heading', { name: 'Người khác thấy gì' })).toBeVisible();
      const eventCard = mai.page.getByRole('region', { name: EVENT_TITLE });
      await expect(eventCard).toBeVisible();
      await expect(eventCard.locator('bdi')).toHaveText('Mai');
      await expect(eventCard.getByText('Đang dùng bí danh', { exact: true })).toBeVisible();
      await expect(eventCard.getByText('Cu Tít mặc định · Bảng điểm không dùng ảnh cũ hay ảnh tải lên.', { exact: true })).toBeVisible();
      await noHorizontalOverflow(mai.page, eventCard);

      await eventCard.getByRole('button', { name: 'Chia sẻ tên và chibi', exact: true }).click();
      await expect(eventCard.getByText('Đang chia sẻ', { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(eventCard.getByRole('button', { name: 'Ẩn tên và chibi', exact: true })).toBeVisible();

      // EventBoard tự cập nhật mỗi 10 giây khi đang trong khung nhìn.
      await board.scrollIntoViewIfNeeded();
      await expect(rows.nth(0).locator('bdi')).toHaveText('Mai', { timeout: 16_000 });
      await expect(rows.nth(0).locator('img')).toBeVisible();
      await expect(rows.nth(0).getByText('5/5', { exact: true })).toBeVisible();
      await expect(rows.nth(1).locator('bdi')).toHaveText('Bạn');
      await expect(rows.nth(1).locator('img')).toHaveCount(0);
      await expect(rows.nth(1).getByText('3/5', { exact: true })).toBeVisible();

      // Ẩn lại thì bảng điểm của Lan quay về bí danh.
      await eventCard.getByRole('button', { name: 'Ẩn tên và chibi', exact: true }).click();
      await expect(eventCard.getByText('Đang dùng bí danh', { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(eventCard.getByRole('button', { name: 'Chia sẻ tên và chibi', exact: true })).toBeVisible();
      await expect(rows.nth(0).locator('bdi')).toHaveText(/^Bạn chơi [0-9a-f]{8}$/, { timeout: 16_000 });
      await expect(rows.nth(0).locator('img')).toHaveCount(0);
    }

    // Kiểm bước xác nhận hủy và rút thật khỏi sự kiện.
    await card.getByRole('button', { name: 'Rút khỏi sự kiện', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Xóa điểm và rút, không thể tham gia lại', exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Hủy', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Rút khỏi sự kiện', exact: true })).toBeVisible();
    await expect(board).toBeVisible();

    await card.getByRole('button', { name: 'Rút khỏi sự kiện', exact: true }).click();
    await card.getByRole('button', { name: 'Xóa điểm và rút, không thể tham gia lại', exact: true }).click();
    await expect(card.getByText('Bạn đã rút khỏi sự kiện.', { exact: true })).toBeVisible();
    await expect(board).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Rút khỏi sự kiện', exact: true })).toHaveCount(0);

    // Phía Mai không còn thấy dòng điểm của Lan sau khi Lan rút.
    const maiEvents = await gwRequest<{ events: { id: string; state: string; standings?: { mine: boolean }[] }[] }>(
      gwOrigin, '/v1/private-events', 'GET', mai.accessToken
    );
    const maiEvent = maiEvents.events.find((e) => e.id === created.id);
    expect(maiEvent?.state).toBe('finalized');
    expect(maiEvent?.standings?.map((row) => row.mine)).toEqual([true]);
  } finally {
    await closeLearner(mai);
    await closeLearner(lan);
    await stopGateway();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
