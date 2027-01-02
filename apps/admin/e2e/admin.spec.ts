import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { DIALECT_DICTIONARY, HONORIFIC_PAIRS_20 } from '@vietlearning/content';
import { ADMIN_PORT, GATEWAY_PORT, LEARNER_ORIGIN } from '../playwright.config';
import { navMenu, openNav } from './helpers';

/**
 * e2e thật: trang quản trị (bản build, cổng ADMIN_PORT) + Gateway thật (PGlite + kho tệp tạm, cổng GATEWAY_PORT).
 * Mọi bí mật sinh ngẫu nhiên cho lần chạy này rồi bỏ; tài khoản thử tạo cục bộ qua đường dẫn công khai + CLI cấp quyền. Không in giá trị bí mật.
 * Ảnh chụp (nếu đặt E2E_SHOTS=<thư mục>) ghi ra ngoài repo.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GATEWAY_DIST = join(ROOT, 'apps/gateway/dist');
const GW = `http://localhost:${GATEWAY_PORT}`;
const ADMIN_ORIGIN = `http://localhost:${ADMIN_PORT}`;
const hex = (n: number) => randomBytes(n).toString('hex');
const PW = `Mk-${hex(8)}-Aa1!`;
const USER = 'chu.app.thu';
const SENDER = 'nguoi.gop.y';
const MODERATOR = 'chu.chat.thu';
const SUPPORT = 'ho.tro.thu';
const ACCOUNT_OWNER = 'chu.taikhoan.thu';
const NAMED = 'nguoi.dat.ten';
const IDENTITY_OWNER = 'chu.anhten.thu';
const ACCOUNT_SUPPORT = 'hotro.taikhoan.thu';
const EDITOR = 'bien.tap.thu';
const IMPORT_EDITOR = 'nhap.bang.thu';
const RELEASE_EDITOR = 'soan.bai.thu';
const REVIEWER = 'duyet.bai.thu';
const TRACE_OWNER = 'chu.net.mau.thu';
const REPORTED = 'nguoi.bi.bao';
const REPORTED_MESSAGE = 'Tin nhắn cần quản trị xem xét.';
const LATER_MESSAGE = 'Tin nhắn gửi sau khi đã báo cáo.';
const SHOTS = process.env.E2E_SHOTS;
/** Hình vẽ người đơn giản 96x96 tự tạo cho test */
const AVATAR = 'UklGRnwBAABXRUJQVlA4IHABAACwDACdASpgAGAAPxGCulUsKKYjJXgK8YAiCUAaXL8HqxLPbVnk17AZQQTNkBKgh6fvGPiCqxqOMx8hLb/pyCM8nyQvZVr75EiLvfwVg8pFn5hPQnqHGkpVdXxIiMQRG33hIfoofuPO0/PRq2mwAAD+7OMvEV9Vwv5mQkISAAAywJnN7pZg9UbOj/Yz30zBtB0fcUZRMM4t5DaAHGTAOgLuqxBY1E02jwJfyj5r56kvCRUeNAHh7Z3iiSkueHFlETqwZB2UC+KaqW3DqT8QpGNlfEoY1lvT97nm91hEqGOnoEz3fvqShrniDIXMLXxCGMy7NcXQ/WX28HBILPm6AyjtlppVr/nTcDHCaZKKgl3DW2rsDD94OyOY6MEjC7GGf8bE4ULn+tOijdMsu+KodDq1UaC24x9wygM20ovXW4C0iDP9mTnQBeuLwJm+FHXYcoNEcBTEuT8apx2YDsIHcGe35CLndgwreAGeKl8V3vcwAA==';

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
  // Menu mới tải số đếm mỗi lần mở trang; bộ e2e chạy dồn nhanh hơn người thật nên chạm trần 120/phút.
  ADMIN_API_RATE_LIMIT_PER_MINUTE: '1000',
  AUTH_LOGIN_SLOWDOWN_MS: '0',
  MAIL_PROVIDER: 'none',
  CORS_ORIGIN: LEARNER_ORIGIN
};

let tmp = '';
let gw: ChildProcess | null = null;
const invites = new Map<string, string>();
let chat: { reportId: string; conversationId: string; reportedToken: string };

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

async function api(path: string, method: string, body?: unknown, token?: string, extra: Record<string, string> = {}): Promise<Response> {
  return fetch(GW + path, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function fixture<T>(path: string, method: string, body?: unknown, token?: string): Promise<T> {
  const response = await api(path, method, body, token);
  if (!response.ok) throw new Error(`Fixture ${method} ${path}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

/** Tài khoản quản trị RIÊNG (spec 2026-12-21): tạo bằng `admin:create`, mật khẩu qua stdin (không bao giờ qua tham số) */
function grant(username: string, role: 'owner' | 'support' | 'editor' | 'reviewer'): void {
  const result = spawnSync(process.execPath, [join(GATEWAY_DIST, 'scripts/admin-cli.js'), 'create', '--username', username, '--role', role, '--password-stdin'], {
    cwd: tmp, env, encoding: 'utf8', timeout: 60_000, input: `${PW}\n`
  });
  const invite = /[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}/.exec(result.stdout ?? '')?.[0];
  if (result.status !== 0 || !invite) throw new Error(`Không cấp được vai trò ${role} qua admin-cli (exit ${result.status})`);
  invites.set(username, invite);
}

async function seedChatReport(reporterToken: string, reported: { accessToken: string; userId: string }): Promise<typeof chat> {
  const reportedToken = reported.accessToken;
  for (const [index, token] of [reporterToken, reportedToken].entries()) {
    await fixture('/v1/me/age', 'PUT', { birthYear: 1990 }, token);
    await fixture('/v1/friends/profile', 'PUT', { displayName: `Người thử ${index}` }, token);
    await fixture('/v1/chat/handle', 'PUT', { handle: `nguoithu${index}` }, token);
  }
  await fixture('/v1/friends/requests', 'POST', { handle: 'nguoithu1' }, reporterToken);
  const { requests } = await fixture<{ requests: { id: string }[] }>('/v1/friends/requests', 'GET', undefined, reportedToken);
  const friendship = await fixture<{ id: string }>(`/v1/friends/requests/${requests[0]!.id}/accept`, 'POST', undefined, reportedToken);
  const { id: conversationId } = await fixture<{ id: string }>('/v1/chat/conversations', 'POST', { peerFriendshipId: friendship.id }, reporterToken);
  const path = `/v1/chat/conversations/${conversationId}/messages`;
  const message = await fixture<{ id: string }>(path, 'POST', textMessage(REPORTED_MESSAGE), reportedToken);
  const { id: reportId } = await fixture<{ id: string }>('/v1/chat/reports', 'POST', {
    conversationId, messageId: message.id, reportedUserId: reported.userId, reason: 'harassment'
  }, reporterToken);
  await fixture(path, 'POST', textMessage(LATER_MESSAGE), reportedToken);
  return { reportId, conversationId, reportedToken };
}

function textMessage(body: string) {
  return { clientMsgId: randomUUID(), kind: 'text', body };
}

/** TOTP RFC 6238 (SHA-1, 30 giây, 6 số) từ chuỗi base32 */
function totp(secret: string, stepOffset = 0): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepOffset));
  const h = createHmac('sha1', key).update(buf).digest();
  const o = h[h.length - 1]! & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}

// PNG 2x2 hợp lệ tối thiểu (tạo bằng zlib để có IDAT đúng)
function png(): Buffer {
  const crc = (b: Buffer) => {
    let c = ~0;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (t: string, d: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const w = 24;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(w, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w * 3 }, (_, i) => (i * 7) % 256))]);
  const raw = Buffer.concat(Array.from({ length: w }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function seedFeedback(token: string, body: string, withImage: boolean): Promise<void> {
  const form = new FormData();
  form.append('meta', JSON.stringify({ kind: 'bug', body, context: { appVersion: '1.0.0', build: '1000000', platform: 'web', osVersion: 'Chrome', locale: 'vi', route: '/luyen-tap', recentRoutes: ['/'] } }));
  if (withImage) form.append('files', new Blob([new Uint8Array(png())], { type: 'image/png' }), 'anh.png');
  const r = await fetch(`${GW}/v1/feedback`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  if (!r.ok) throw new Error(`seed feedback ${r.status}`);
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
}
async function noA11yViolations(page: Page): Promise<void> {
  // Chờ animation hữu hạn chạy xong rồi mới đo tương phản: đo giữa chừng khiến chip
  // (vd. trạng thái "đã tiếp nhận") bị tính màu đang chuyển và báo lỗi giả. Animation
  // vô hạn không chờ; đặt trần 5 giây để không treo khi trang còn chuyển động dai.
  await page.evaluate(async () => {
    const pending = document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
    await Promise.race([
      Promise.allSettled(pending.map((a) => a.finished)),
      new Promise<void>((resolve) => setTimeout(() => resolve(), 5000))
    ]);
  });
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
}

async function enrollStaff(page: Page, username: string, inspectEnrollment = false): Promise<string> {
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PW);
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(page.getByRole('heading', { name: 'Đăng ký mã 6 số lần đầu' })).toBeVisible();
  await page.getByLabel('Mã mời').fill(invites.get(username)!);
  await page.getByRole('button', { name: 'Tạo mã QR' }).click();
  await expect(page.getByRole('heading', { name: 'Quét mã QR' })).toBeVisible();
  if (inspectEnrollment) {
    await noA11yViolations(page);
    await shot(page, '2-ma-qr');
  }
  const secret = (await page.locator('code.secret').textContent())!.trim();
  await page.getByLabel('Mã 6 số').fill(totp(secret));
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByRole('heading', { name: 'Chép 10 mã dự phòng' })).toBeVisible();
  const backup = (await page.locator('ul.codes code').first().textContent())!.trim();
  await expect(page.locator('ul.codes li')).toHaveCount(10);
  await page.getByRole('button', { name: 'Tôi đã lưu' }).click();
  return backup;
}

/** Chi tiết phiếu là hộp thoại modal (như prototype): đóng trước khi thao tác ngoài hộp thoại. */
async function closeCase(page: Page) {
  await page.getByRole('button', { name: 'Đóng chi tiết' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  tmp = mkdtempSync(join(tmpdir(), 'admin-e2e-'));
  env.PGLITE_DIR = join(tmp, 'pg');
  env.BLOB_DIR = join(tmp, 'blobs');
  env.BECUTIT_ENV_FILE = join(tmp, 'unused.env');
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  await startGateway();
  const register = (username: string) => fixture<{ accessToken: string; userId: string }>('/v1/auth/register', 'POST', { username, password: PW });
  const reporter = await register(SENDER);
  const reported = await register(REPORTED);
  // Gateway development dùng cùng quy trình với content:seed. Đợi bản đầu ghi xong trước khi đóng PGlite.
  await waitFor(`${GW}/v1/content/manifest`);
  // PGlite chỉ một tiến trình: dừng Gateway trước khi cho CLI mở DB.
  await stopGateway();
  grant(USER, 'owner');
  grant(MODERATOR, 'owner');
  grant(SUPPORT, 'support');
  grant(ACCOUNT_OWNER, 'owner');
  grant(IDENTITY_OWNER, 'owner');
  grant(ACCOUNT_SUPPORT, 'support');
  grant(EDITOR, 'editor');
  grant(IMPORT_EDITOR, 'editor');
  grant(RELEASE_EDITOR, 'editor');
  grant(REVIEWER, 'reviewer');
  grant(TRACE_OWNER, 'owner');
  await startGateway();
  await seedFeedback(reporter.accessToken, 'Màn luyện tập bị đứng khi bấm nghe mẫu hai lần. <script>window.__xss=1</script>', true);
  await seedFeedback(reporter.accessToken, 'Em muốn có thêm bài tập về thanh điệu', false);
  chat = await seedChatReport(reporter.accessToken, reported);
});

test.afterAll(async () => {
  await stopGateway();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

test('vẽ và lưu nét chữ in, rồi soạn và xem trước mọi dạng bài', async ({ page }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(10_000);
  const auth = page.waitForRequest((request) => request.url() === `${GW}/admin/v1/session` && Boolean(request.headers().authorization));
  await page.goto(ADMIN_ORIGIN);
  await enrollStaff(page, TRACE_OWNER);
  const guide = page.getByRole('button', { name: 'Bỏ qua', exact: true });
  if (await guide.isVisible()) await guide.click();
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await page.getByRole('combobox', { name: 'Soạn mục mới' }).selectOption('letter');
  await page.getByLabel('Mặt chữ', { exact: true }).fill('f');
  await page.getByLabel('Cách đọc', { exact: true }).fill('ép');
  const grid = page.getByRole('img', { name: 'Lưới vẽ nét mẫu' });
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const draw = async ([start, ...points]: [number, number][]) => {
    await page.mouse.move(box.x + box.width * start[0], box.y + box.height * start[1]);
    await page.mouse.down();
    for (const [x, y] of points) await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 5 });
    await page.mouse.up();
  };
  await draw([[0.62, 0.29], [0.53, 0.265], [0.45, 0.275], [0.41, 0.31], [0.40, 0.625]]);
  await draw([[0.27, 0.43], [0.6, 0.43]]);
  await expect(grid.locator('path')).toHaveCount(2);
  await shot(page, '663-01-ve-net-mau');
  const save = page.waitForResponse((response) => response.url().endsWith('/content/items') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  const result = await save;
  expect(result.status()).toBe(200);
  const guideEntry = (await result.json()).current;
  expect(guideEntry.doc.traceGuide.strokes).toHaveLength(2);
  await expect(page.getByRole('button', { name: 'Gửi duyệt', exact: true })).toBeVisible();

  // Thêm hai mục thử đã duyệt để bộ chọn bài có đủ dữ liệu trong kho quản trị tạm.
  const token = (await auth).headers().authorization.slice('Bearer '.length);
  const approvedRef = async (kind: string, doc: object) => {
    const { current } = await fixture<{ current: { id: string; hash: string } }>('/admin/v1/content/items', 'POST', { kind, doc }, token);
    const path = `/admin/v1/content/items/${current.id}`;
    const submitted = await fixture<{ current: { hash: string } }>(`${path}/submit`, 'POST', { baseHash: current.hash }, token);
    await fixture(`${path}/approve`, 'POST', { baseHash: submitted.current.hash }, token);
    return current.id;
  };
  const pair = await approvedRef('honorific_pair', HONORIFIC_PAIRS_20[0]);
  const dialectEntry = await approvedRef('dialect_entry', DIALECT_DICTIONARY[0]);

  const create = page.getByRole('combobox', { name: 'Soạn mục mới' });
  await create.selectOption('media');
  await page.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await page.getByLabel('Tệp ảnh').setInputFiles({ name: 'tranh-thu.png', mimeType: 'image/png', buffer: png() });
  await page.getByLabel('Mô tả ảnh tiếng Việt').fill('Hình thử cho tiếng mẫu');
  await page.getByLabel('Mô tả ảnh tiếng Anh').fill('Sample syllable image');
  const upload = page.waitForResponse((response) => response.url().endsWith('/media/upload'));
  await page.getByRole('button', { name: 'Lưu tranh' }).click();
  const image = (await (await upload).json()).current.id as string;

  await create.selectOption('syllable');
  await page.getByLabel('Tiếng Việt', { exact: true }).fill('á');
  await page.getByLabel('Tiếng Anh', { exact: true }).fill('sample sound');
  const find = async (label: RegExp, id: string) => {
    await page.getByRole('searchbox', { name: label }).fill(id);
    await page.locator('.content-results').getByText(id, { exact: true }).click();
  };
  await find(/^Tìm vần$/i, 'l1');
  await page.getByLabel('Thanh điệu', { exact: true }).selectOption('sac');
  await find(/^Tìm tranh$/i, image);
  const saveSyllable = page.waitForResponse((response) => response.url().endsWith('/content/items') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  const syllable = (await (await saveSyllable).json()).current.id as string;
  const audio = page.locator('fieldset.audio-panel');
  for (const [index, region] of ['north', 'central', 'south'].entries()) {
    const samples = 8_000;
    const wav = Buffer.alloc(44 + 2 * samples);
    wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write('data', 36); wav.writeUInt32LE(2 * samples, 40);
    wav.writeInt16LE(400 + index, 44);
    await audio.locator('select').selectOption(region);
    const uploaded = page.waitForResponse((response) => response.url().endsWith('/content/audio') && response.request().method() === 'POST');
    await audio.locator('input[type=file]').setInputFiles({ name: 'thu.wav', mimeType: 'audio/wav', buffer: wav });
    expect((await uploaded).status()).toBe(201);
    await audio.getByRole('button', { name: 'Duyệt', exact: true }).click();
    await expect(audio.getByText('Đã duyệt', { exact: true })).toBeVisible();
  }
  await audio.scrollIntoViewIfNeeded();
  await shot(page, '663-03-tieng-va-ban-ghi');

  const cases: Array<{ type: string; ref?: string; glyph?: string }> = [
    { type: 'meaning', ref: 'w1' }, { type: 'listen', ref: 'w1' },
    { type: 'fill', ref: 's1' }, { type: 'build', ref: 's1' }, { type: 'speak', ref: 's1' },
    { type: 'tone' }, { type: 'pronoun', ref: pair }, { type: 'dialect', ref: dialectEntry },
    { type: 'situation', ref: 'hs1' }, { type: 'story', ref: 'st1' },
    { type: 'teach', ref: syllable }, { type: 'pickImage', ref: syllable },
    { type: 'listenPick', ref: syllable }, { type: 'assemble', ref: syllable }, { type: 'trace', glyph: guideEntry.id },
  ];
  const lesson = page.locator('.content-lesson');
  const preview = page.getByRole('dialog');
  const selectOverview = () => page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Lộ trình', exact: true }).click();
  const switchUnit = async (unitName: RegExp, expectDiscard: boolean) => {
    await page.getByRole('button', { name: unitName }).click();
    if (expectDiscard) {
      const discard = page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' });
      await discard.getByRole('button', { name: 'Bỏ thay đổi' }).click();
    }
  };
  const checkTraceCss = async (board: Locator) => {
    // Playwright coi <path> thẳng đứng/ngang hoặc chấm (width hoặc height = 0) là hidden.
    await expect(board.locator('.trace-ghost').first()).toBeAttached();
    const style = await board.locator('.trace-ghost').first().evaluate((el) => {
      const computed = getComputedStyle(el);
      return { fill: computed.fill, stroke: computed.stroke };
    });
    expect(style.fill).toBe('none');
    expect(style.stroke).not.toBe('none');
  };
  const addAndPreviewAll = async (unitName: RegExp, lessonName: RegExp, shotPrefix: string, expectDiscard: boolean, captureTraceShot = false) => {
    await switchUnit(unitName, expectDiscard);
    await page.getByRole('button', { name: lessonName }).click();
    const initialCount = await lesson.locator('.content-order-row').count();
    for (const [index, { type, ref, glyph }] of cases.entries()) {
      await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption(type);
      if (ref === syllable && ['teach', 'pickImage'].includes(type)) {
        await lesson.getByRole('combobox', { name: 'Nội dung bài tập' }).selectOption('syllable');
      }
      if (ref) {
        await lesson.locator('.content-add').getByRole('searchbox').fill(ref);
        await lesson.locator('.content-add .content-results').getByText(ref, { exact: true }).click();
      }
      if (type === 'tone') await lesson.getByLabel('Tiếng Việt', { exact: true }).fill('ba');
      if (type === 'trace' && glyph) {
        const glyphSelect = lesson.getByRole('combobox', { name: 'Chữ hoặc dấu cần tô' });
        await expect(glyphSelect.locator(`option[value="${glyph}"]`)).toBeAttached();
        await glyphSelect.selectOption(glyph);
      }
      await lesson.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
      await expect(lesson.locator('.content-order-row')).toHaveCount(initialCount + index + 1);
      if (index > 0) {
        const rows = lesson.locator('.content-order-row');
        const position = initialCount + index + 1;
        const name = (await rows.nth(position - 1).locator('strong').innerText()).replace(/^\d+\. /, '');
        await lesson.getByRole('button', { name: new RegExp(`^Đưa ${position}\\..* lên$`) }).click();
        await expect(rows.nth(position - 2).locator('strong')).toHaveText(`${position - 1}. ${name}`);
      }
    }
    await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
    await expect(preview.locator('.content-preview.cu')).toBeVisible();
    await preview.getByRole('combobox').selectOption('central');
    await shot(page, shotPrefix);
    let sawCustomTrace = false;
    const total = initialCount + cases.length;
    for (let i = 0; i < total; i++) {
      await expect(preview.locator('.content-preview.cu')).toBeVisible();
      const customBoard = preview.getByLabel('Khung tô f, nét 1 trên 2');
      if (await customBoard.isVisible()) {
        await checkTraceCss(customBoard);
        if (captureTraceShot) await shot(page, '663-04-to-net-vua-ve');
        sawCustomTrace = true;
      }
      await preview.getByRole('button', { name: 'Bài tập sau' }).click();
    }
    expect(sawCustomTrace).toBe(true);
    await preview.getByRole('button', { name: 'Đóng xem trước' }).click();
  };

  await selectOverview();
  // Chương Nguyên âm (bài 2 “ă và â”, KHÔNG đụng bài 1 “a và o”).
  await addAndPreviewAll(/Nguyên âm.*u0a$/, /^ă và â\s/, '663-02-xem-truoc-bai', false, true);

  // Bài đã phát hành (u0al2): ẩn nút Xóa hẳn bài theo deletionStatus, giữ Ngừng dùng bài; máy chủ vẫn chặn 409 nếu gọi thẳng.
  await expect(lesson.getByRole('button', { name: 'Ngừng dùng bài', exact: true })).toBeVisible();
  await expect(lesson.getByRole('button', { name: 'Xóa hẳn bài', exact: true })).toHaveCount(0);
  const u0aDeletion = await fixture<{ item: boolean; lessons: string[]; reason?: string }>('/admin/v1/content/items/u0a/deletion', 'GET', undefined, token);
  expect(u0aDeletion.item).toBe(false);
  expect(u0aDeletion.reason).toBe('published');
  expect(u0aDeletion.lessons).not.toContain('u0al2');
  const u0aDetail = await fixture<{ current: { hash: string } }>('/admin/v1/content/items/u0a', 'GET', undefined, token);
  const deleteBlocked = await api('/admin/v1/content/items/u0a/lessons/u0al2', 'DELETE', { baseHash: u0aDetail.current.hash }, token);
  expect(deleteBlocked.status).toBe(409);
  expect((await deleteBlocked.json()).error).toBe('bad_state');
  await shot(page, '663-09-loi-xoa-bai-da-phat-hanh');

  // Chương Dấu thanh và chương Vần dễ: thêm đủ mọi dạng bài, xem trước và không lưu đè dữ liệu gốc.
  await addAndPreviewAll(/Dấu thanh.*u0b$/, /^Ngang, huyền, sắc\s/, '663-07-xem-truoc-dau-thanh', true);
  await addAndPreviewAll(/Vần dễ.*u0d$/, /^an, ăn, ân\s/, '663-08-xem-truoc-van', true);

  // Quay lại u0a: kiểm bỏ bài mới chưa lưu tại chỗ, rồi tạo bài mới gắn nét vẽ từ form, lưu, tải lại xem trước và xóa bằng nút Xóa hẳn bài.
  await switchUnit(/Nguyên âm.*u0a$/, true);
  await page.getByRole('button', { name: 'Thêm bài học', exact: true }).click();
  await lesson.getByLabel('Tiêu đề tiếng Việt').fill('Bài nháp chưa lưu');
  await lesson.getByRole('button', { name: 'Bỏ bài mới', exact: true }).click();
  await expect(page.getByText('Đã bỏ bài mới chưa lưu.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Bài nháp chưa lưu/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Thêm bài học', exact: true }).click();
  await lesson.getByLabel('Tiêu đề tiếng Việt').fill('Bài thử các dạng');
  await lesson.getByLabel('Tiêu đề tiếng Anh').fill('Exercise authoring test');
  await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('trace');
  const glyphSelect = lesson.getByRole('combobox', { name: 'Chữ hoặc dấu cần tô' });
  await expect(glyphSelect.locator(`option[value="${guideEntry.id}"]`)).toBeAttached();
  await glyphSelect.selectOption(guideEntry.id);
  await lesson.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
  await expect(lesson.locator('.content-order-row')).toHaveCount(1);

  const unitPath = '/admin/v1/content/items/u0a';
  const unitSaved = page.waitForResponse((response) => response.url() === `${GW}${unitPath}` && response.request().method() === 'PUT');
  await page.locator('.content-detail').getByRole('button', { name: 'Lưu', exact: true }).click();
  const { current } = await (await unitSaved).json();
  const draft = current.doc.lessons.find(({ title }: { title: string }) => title === 'Bài thử các dạng');
  expect(draft.exercises).toEqual([{ type: 'traceLetter', letter: guideEntry.id }]);

  await page.reload();
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await selectOverview();
  await page.getByRole('button', { name: /Nguyên âm.*u0a$/ }).click();
  await page.getByRole('button', { name: /^Bài thử các dạng/ }).click();
  await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
  const savedBoard = preview.getByLabel('Khung tô f, nét 1 trên 2');
  await expect(savedBoard).toBeVisible();
  await checkTraceCss(savedBoard);
  await preview.getByRole('button', { name: 'Đóng xem trước' }).click();

  await lesson.getByRole('button', { name: 'Xóa hẳn bài', exact: true }).click();
  await shot(page, '663-06-xac-nhan-xoa-bai');
  const deletedLesson = page.waitForResponse((response) =>
    response.url() === `${GW}${unitPath}/lessons/${draft.id}` && response.request().method() === 'DELETE');
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận xóa hẳn', exact: true }).click();
  expect(await (await deletedLesson).json()).toEqual({ removed: true });
  await expect(page.getByText('Đã xóa hẳn bài chưa phát hành.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Bài thử các dạng/ })).toHaveCount(0);

  await page.reload();
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  const disposable = page.getByRole('combobox', { name: 'Soạn mục mới' });
  await disposable.selectOption('word');
  await page.getByLabel('Tiếng Việt', { exact: true }).fill('từ tạm để xóa');
  await page.getByLabel('Tiếng Anh', { exact: true }).fill('temporary word');
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  await page.getByRole('button', { name: 'Xóa hẳn', exact: true }).click();
  await shot(page, '663-05-xac-nhan-xoa-muc');
  const removed = page.waitForResponse((response) => /\/items\/w\d+$/.test(response.url()) && response.request().method() === 'DELETE');
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận xóa hẳn', exact: true }).click();
  expect(await (await removed).json()).toEqual({ removed: true });
  await expect(page.getByText('Đã xóa mục chưa phát hành khỏi kho.')).toBeVisible();
});

test('soạn, duyệt, phát hành: app đang làm bài chỉ dùng bản mới khi mở lại bài', async ({ page, context }) => {
  const word = 'cây bàng';
  const meaning = 'tropical almond tree';
  const lessonTitle = 'Xin chào và cây bàng';
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const unit = page.locator('.content-detail .content-editor');
  const wordEditor = page.locator('.content-editor');
  const selectWord = async () => {
    await page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Kho học liệu', exact: true }).click();
    await page.getByLabel('Tìm nội dung').fill(word);
    await page.getByRole('button', { name: /^cây bàng.*w\d+/ }).click();
  };
  const selectUnit = async () => {
    await page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Lộ trình', exact: true }).click();
    await page.getByRole('button', { name: 'Chào hỏi & xưng hô u1', exact: true }).click();
  };

  await page.goto(ADMIN_ORIGIN);
  await enrollStaff(page, RELEASE_EDITOR);
  await button('Bỏ qua').click();
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await page.getByRole('combobox', { name: 'Soạn mục mới' }).selectOption('word');
  await page.getByLabel('Tiếng Việt', { exact: true }).fill(word);
  await page.getByLabel('Tiếng Anh', { exact: true }).fill(meaning);
  await button('Tạo bản nháp').click();
  await button('Gửi duyệt').click();
  await expect(wordEditor.locator('.badge').filter({ hasText: /^Chờ duyệt$/ })).toBeVisible();
  await expect(wordEditor.getByRole('button', { name: 'Duyệt', exact: true })).toHaveCount(0);
  await expect(navMenu(page).getByRole('button', { name: /^Phát hành/ })).toHaveCount(0);

  await selectUnit();
  const lesson = unit.locator('.content-lesson');
  await lesson.getByLabel('Tiêu đề tiếng Việt').fill(lessonTitle);
  await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption('meaning');
  await lesson.getByLabel('Tìm từ', { exact: true }).fill(word);
  await lesson.getByRole('button', { name: /^cây bàng.*w\d+/ }).click();
  await lesson.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
  // Đưa câu mới lên đầu để có thể kiểm ngay khi mở lại bài.
  for (let position = 9; position > 1; position--) {
    await lesson.getByRole('button', { name: new RegExp(`^Đưa ${position}\\..* lên$`) }).click();
  }
  await unit.getByRole('button', { name: 'Lưu', exact: true }).click();
  await unit.getByRole('button', { name: 'Gửi duyệt', exact: true }).click();
  await expect(unit.locator('.content-editor-head .badge')).toHaveText('Chờ duyệt');
  await expect(unit.getByRole('button', { name: 'Duyệt', exact: true })).toHaveCount(0);
  await button('Đăng xuất').click();

  await enrollStaff(page, REVIEWER);
  await button('Bỏ qua').click();
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await selectWord();
  await wordEditor.getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(wordEditor.locator('.content-editor-head .badge')).toHaveText('Đã duyệt');
  await selectUnit();
  await unit.getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(unit.locator('.content-editor-head .badge')).toHaveText('Đã duyệt');

  const learner = await context.newPage();
  await learner.addInitScript(() => {
    localStorage.setItem('becutit.welcome', '1');
    localStorage.setItem('becutit.learner-tour', '1');
    // Hướng dẫn chiếu sáng từng màn (PR 612): đánh dấu đã xem để không che nút trong bài.
    for (const id of ['bai-hoc', 'hoi-thoai', 'ban-be', 'ho-so']) localStorage.setItem(`becutit.tour.${id}`, '1');
    if (localStorage.getItem('becutit.learner')) return;
    localStorage.setItem('becutit.learner', JSON.stringify({
      version: 1, state: { profile: { onboarded: true, skipIntro: true } }
    }));
  });
  const cachedVersion = () => learner.evaluate(async () => {
    const hit = await caches.match('https://content.becutit.invalid/manifest.json', { cacheName: 'becutit-content-v1' });
    return hit ? (await hit.json()).version : null;
  });
  await learner.goto(LEARNER_ORIGIN);
  await expect.poll(cachedVersion).toBe(1);
  const path = learner.getByRole('region', { name: 'Lộ trình A1' });
  const firstLesson = path.locator('a[data-lesson="u1l1"]');
  await firstLesson.click();
  const question = learner.locator('#ct-ex-q');
  const progress = learner.getByRole('progressbar', { name: 'Tiến độ bài học' });
  const continueTeaching = learner.getByRole('button', { name: 'Tiếp tục', exact: true });
  await continueTeaching.click();
  await expect(question).toHaveText('“xin chào” nghĩa là gì?');
  await learner.getByRole('button', { name: 'hello', exact: true }).click();
  await learner.getByRole('button', { name: 'Tiếp →', exact: true }).click();
  await continueTeaching.click();
  await expect(question).toHaveText('“cảm ơn” nghĩa là gì?');
  await expect(progress).toHaveAttribute('aria-valuenow', '3');
  const choices = learner.getByRole('group', { name: 'Lựa chọn' }).getByRole('button');
  const before = await choices.allTextContents();
  const total = await progress.getAttribute('aria-valuemax');

  await openNav(page, 'Bài học', 'Phát hành');
  await button('Phát hành ngay').click();
  await page.getByRole('dialog', { name: 'Phát hành bản mới?' }).getByRole('button', { name: 'Phát hành ngay' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã phát hành bản 2.' })).toBeVisible();

  // Qua ngưỡng kiểm lại 30 phút và phát tín hiệu trở về app trong Chrome headless.
  await learner.clock.setSystemTime(Date.now() + 31 * 60_000);
  await learner.bringToFront();
  await learner.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(cachedVersion).toBe(2);
  await expect(question).toHaveText('“cảm ơn” nghĩa là gì?');
  await expect(choices).toHaveText(before);
  await expect(progress).toHaveAttribute('aria-valuenow', '3');
  await expect(progress).toHaveAttribute('aria-valuemax', total!);

  await learner.getByRole('button', { name: 'Đóng bài học' }).click();
  await expect(path.getByRole('heading', { name: lessonTitle, exact: true })).toBeVisible();
  await firstLesson.click();
  await expect(question).toHaveText(`“${word}” nghĩa là gì?`);
  await expect(learner.getByRole('group', { name: 'Lựa chọn' })
    .getByRole('button', { name: meaning, exact: true })).toBeVisible();
});

test('luồng đầy đủ: đăng ký mã 6 số lần đầu → hàng chờ → ảnh hiện thật → đổi trạng thái → tải lại vẫn đăng nhập → đăng xuất → vào lại bằng mã dự phòng', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => /Content Security Policy|Refused to/i.test(m.text()) && violations.push(m.text()));
  await page.goto(ADMIN_ORIGIN + '/');
  await expect(page.getByRole('heading', { name: 'Đăng nhập quản trị' })).toBeVisible();
  await noA11yViolations(page);
  await shot(page, '1-dang-nhap');

  const backup = await enrollStaff(page, USER, true);

  // Gợi ý lần đầu xuất hiện sau đăng nhập thật, không chặn thao tác xử lý góp ý.
  const guide = page.getByRole('button', { name: 'Hướng dẫn quản trị', exact: true });
  const skipGuide = page.getByRole('button', { name: 'Bỏ qua', exact: true });
  await expect(guide).toBeVisible();
  await expect(skipGuide).toBeVisible();
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  await guide.click();
  const spotlight = page.getByRole('dialog');
  await expect(spotlight).toHaveAttribute('data-spotlight-step', 'workspace');
  await expect(spotlight.locator('[data-spotlight-hole]')).toBeVisible();
  await spotlight.getByRole('button', { name: 'Tiếp theo' }).click();
  await expect(spotlight).toHaveAttribute('data-spotlight-step', 'control-overview');
  await page.keyboard.press('Escape');
  await expect(spotlight).toHaveCount(0);
  await expect(guide).toBeFocused();

  // Mở Cần xử lý > Góp ý: 2 góp ý, 2 chưa xong
  await openNav(page, 'Cần xử lý', 'Góp ý');
  await expect(page.getByRole('heading', { name: 'Góp ý chờ xử lý' })).toBeVisible();
  await expect(page.getByText('2 chưa xong')).toBeVisible();
  await page.getByRole('button', { name: /Màn luyện tập bị đứng/ }).click();
  const img = page.getByRole('img', { name: 'Ảnh đính kèm 1' });
  await expect(img).toBeVisible();
  // ảnh từ nguồn khác (Gateway) hiện thật trong trình duyệt dưới CSP
  await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  // nội dung có thẻ <script> chỉ là chữ, không chạy
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  await expect(page.getByRole('article').getByText('<script>window.__xss=1</script>', { exact: false })).toBeVisible();
  await noA11yViolations(page);
  await shot(page, '3-chi-tiet-anh');

  await closeCase(page);

  // bộ lọc
  await page.getByLabel('Loại').selectOption('idea');
  await expect(page.getByText('Không có góp ý nào khớp bộ lọc.')).toBeVisible();
  await page.getByLabel('Loại').selectOption('');
  await expect(page.getByRole('button', { name: /Màn luyện tập bị đứng/ })).toBeVisible();

  // đổi trạng thái + lời nhắn
  await page.getByRole('button', { name: /Màn luyện tập bị đứng/ }).click();
  await page.getByLabel('Trạng thái mới').selectOption('done');
  await page.getByLabel(/Lời nhắn cho người gửi/).fill('Cảm ơn bạn, đã sửa ở bản sau.');
  await page.getByRole('button', { name: 'Lưu và gửi' }).click();
  await expect(page.getByText('Đã lưu.')).toBeVisible();
  await expect(page.getByText('1 chưa xong')).toBeVisible();
  await shot(page, '4-da-xong');
  await closeCase(page);

  // nhật ký (owner)
  await openNav(page, 'Hệ thống', 'Lịch sử', 'Nhật ký');
  await expect(page.getByRole('heading', { name: 'Nhật ký quản trị', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Đổi trạng thái góp ý', level: 3 }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Xem tệp đính kèm', level: 3 }).first()).toBeVisible();
  await shot(page, '5-nhat-ky');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, '5b-nhat-ky-ca-trang.png'), fullPage: true, animations: 'disabled' });

  // màn bật/tắt và giới hạn (tách 2 thẻ)
  await openNav(page, 'Hệ thống', 'Tính năng & giới hạn');
  await expect(page.getByRole('heading', { name: 'Tính năng & giới hạn', level: 2 })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: join(SHOTS, '6-bat-tat-va-gioi-han.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('tab', { name: 'Bạn bè & chat' }).click();
  const suggestions = page.getByRole('switch', { name: 'Gợi ý kết bạn' });
  await expect(suggestions).toBeVisible();
  await suggestions.scrollIntoViewIfNeeded();
  await shot(page, '6b-cong-tac-goi-y-ket-ban');

  await openNav(page, 'Hệ thống', 'Bảo trì & cập nhật');
  await expect(page.getByRole('region', { name: 'Dịch vụ đã cấu hình' })).toBeVisible();

  // tải lại trang: khôi phục phiên bằng cookie HttpOnly và giữ đúng hash đang mở
  await page.reload();
  await expect(guide).toBeVisible();
  await expect(skipGuide).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Bảo trì & cập nhật', level: 2 })).toBeVisible();
  const stored = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  expect(stored).toEqual({ local: [[expect.stringMatching(/^cutit:admin-guide:v1:[0-9a-f]{64}$/), '1']], session: [] });
  expect(await page.evaluate(() => document.cookie)).toBe('');

  // đăng xuất → mã dự phòng
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await expect(page.getByRole('heading', { name: 'Đăng nhập quản trị' })).toBeVisible();
  await page.getByLabel('Tên đăng nhập').fill(USER);
  await page.getByLabel('Mật khẩu').fill(PW);
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(page.getByRole('heading', { name: 'Nhập mã 6 số' })).toBeVisible();
  await page.getByRole('button', { name: 'Dùng mã dự phòng' }).click();
  await page.getByLabel('Mã dự phòng').fill(backup);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page.getByRole('heading', { name: 'Việc cần làm', level: 1 })).toBeVisible();

  // Task 8: soạn và gửi duyệt qua API thật, rồi chủ app tự duyệt bài của mình.
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');
  await page.getByRole('combobox', { name: 'Soạn mục mới' }).selectOption('word');
  await page.getByLabel('Tiếng Việt', { exact: true }).fill('cải thìa thử nghiệm');
  await page.getByLabel('Tiếng Anh', { exact: true }).fill('bok choy');
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  await page.getByRole('button', { name: 'Gửi duyệt', exact: true }).click();
  await page.locator('.content-editor').getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(page.getByText('Đã duyệt.')).toBeVisible();

  expect(violations).toEqual([]);
});

test('người lạ: đăng nhập tài khoản không có vai trò bị từ chối bằng đúng một thông báo', async ({ page }) => {
  await page.goto(ADMIN_ORIGIN + '/');
  await page.getByLabel('Tên đăng nhập').fill(SENDER);
  await page.getByLabel('Mật khẩu').fill(PW);
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(page.getByRole('alert')).toHaveText('Sai tên đăng nhập hoặc mật khẩu.');
});

test('tài khoản người học: chủ app tìm, khóa có lý do rồi mở khóa; support chỉ xem, gọi thẳng lệnh khóa bị 403', async ({ page, browser }) => {
  const learner = (await fixture('/v1/auth/guest', 'POST', {})) as { userId: string; accessToken: string };
  await page.goto(ADMIN_ORIGIN + '/');
  await enrollStaff(page, ACCOUNT_OWNER);
  await openNav(page, 'Người học', 'Tài khoản');
  await page.getByRole('searchbox').fill(learner.userId.slice(0, 13));
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`Khách ${learner.userId.slice(0, 8)}`) }).click();
  await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
  await page.getByLabel(/^Lý do khóa/).fill('Thử khóa trong e2e');
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await page.getByRole('button', { name: 'Khóa tài khoản này' }).click();
  await expect(page.getByText('Đã khóa tài khoản.')).toBeVisible();
  expect((await api('/v1/me/identities', 'GET', undefined, learner.accessToken)).status).toBe(403);
  await page.getByRole('button', { name: 'Mở khóa tài khoản' }).click();
  await page.getByRole('button', { name: 'Xác nhận mở khóa' }).click();
  await expect(page.getByText('Đã mở khóa tài khoản.')).toBeVisible();

  const other = await browser.newPage();
  await other.goto(ADMIN_ORIGIN + '/');
  const session = other.waitForResponse((r) => r.url() === GW + '/admin/v1/session' && r.request().method() === 'GET');
  await enrollStaff(other, ACCOUNT_SUPPORT);
  const auth = await (await session).request().headerValue('authorization');
  await other.locator('#ops-nav').getByRole('button', { name: 'Người học' }).click();
  await other.getByRole('button', { name: new RegExp(`Khách ${learner.userId.slice(0, 8)}`) }).click();
  await expect(other.getByText('Chỉ chủ app khóa hoặc mở khóa được.')).toBeVisible();
  await expect(other.getByRole('button', { name: 'Khóa tài khoản', exact: true })).toHaveCount(0);
  const refused = await api(`/admin/v1/users/${learner.userId}/lock`, 'POST', { reason: 'không được phép' }, auth!.slice(7));
  expect(refused.status).toBe(403);
  await other.close();
});

test('chủ app thấy người học dùng app nào, nhắc đổi ảnh và tên; người học tự đổi; gỡ thì người học được báo', async ({ page, browser }) => {
  const from = (channel: string, build: string) => ({ 'x-app-channel': channel, 'x-app-build': build });
  const guest = (channel: string, build: string) => api('/v1/auth/guest', 'POST', {}, undefined, from(channel, build));
  const learner = (await (await api('/v1/auth/register', 'POST', { username: NAMED, password: PW }, undefined, from('rn', '2000001'))).json()) as { userId: string; accessToken: string; refreshToken: string };
  await guest('apk', '1000078');
  await guest('web', '1000078');
  await fixture('/v1/friends/profile', 'PUT', { displayName: 'Tên cần đổi' }, learner.accessToken);
  expect((await api('/v1/me/avatar', 'PUT', { image: AVATAR }, learner.accessToken)).status).toBe(204);
  const both = async (name: string, focus: Locator, at = page) => {
    const page = at;
    await noA11yViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await focus.scrollIntoViewIfNeeded();
    await shot(page, `${name}-may-tinh`);
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await focus.scrollIntoViewIfNeeded();
    await shot(page, `${name}-dien-thoai`);
    await page.setViewportSize(size);
  };

  await page.goto(ADMIN_ORIGIN + '/');
  await enrollStaff(page, IDENTITY_OWNER);
  await openNav(page, 'Tổng quan', 'Số liệu');
  const apps = page.getByRole('region', { name: 'Người học đang dùng app nào' });
  await expect(apps.getByRole('row', { name: /App React Native 2\.0\.1/ })).toBeVisible();
  await both('app-dang-dung', apps);

  await openNav(page, 'Người học', 'Tài khoản');
  await page.getByRole('searchbox').fill(learner.userId);
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await page.getByRole('button', { name: /Tên cần đổi/ }).click();
  await page.getByRole('button', { name: 'Xem ảnh' }).click();
  const picture = page.getByRole('img', { name: 'Ảnh đại diện của Tên cần đổi' });
  await expect.poll(() => picture.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(96);
  await both('tai-khoan-anh-dai-dien', picture);

  // Nhắc đổi tên và đổi ảnh: người học vẫn dùng bình thường, thấy lời nhắn trong Hồ sơ rồi tự đổi
  await page.getByRole('button', { name: 'Nhắc đổi tên' }).click();
  await page.getByLabel('Lý do, người học sẽ thấy').selectOption('impersonation');
  await both('nhac-doi-ten', page.getByRole('button', { name: 'Gửi lời nhắc' }));
  await page.getByRole('button', { name: 'Gửi lời nhắc' }).click();
  await expect(page.getByText('Đã gửi lời nhắc.')).toBeVisible();
  await page.getByRole('button', { name: 'Nhắc đổi ảnh' }).click();
  await page.getByLabel('Lý do, người học sẽ thấy').selectOption('personal_info');
  await page.getByRole('button', { name: 'Gửi lời nhắc' }).click();
  await expect(page.getByText(/Lộ thông tin riêng\. Người học chưa xem\./)).toBeVisible();
  await both('tai-khoan-da-nhac', page.getByText('Lời nhắc về ảnh'));

  const context = await browser.newContext({ locale: 'vi-VN' });
  try {
    const app = await context.newPage();
    await app.addInitScript((auth) => {
      localStorage.setItem('becutit.welcome', '1');
      localStorage.setItem('becutit.learner-tour', '1');
      // Hướng dẫn chiếu sáng từng màn (PR 612): đánh dấu đã xem để không che nút trong bài.
      for (const id of ['bai-hoc', 'hoi-thoai', 'ban-be', 'ho-so']) localStorage.setItem(`becutit.tour.${id}`, '1');
      if (localStorage.getItem('becutit.auth')) return;
      localStorage.setItem('becutit.auth', auth);
      localStorage.setItem('becutit.learner', JSON.stringify({ version: 1, state: { profile: { onboarded: true, skipIntro: true } } }));
    }, JSON.stringify({ userId: learner.userId, refreshToken: learner.refreshToken, recoveryCode: null, kind: 'account', providers: ['password'] }));
    await app.goto(`${LEARNER_ORIGIN}/ho-so`);
    const notes = app.getByRole('region', { name: 'Lời nhắn về hồ sơ' });
    await expect(notes.getByRole('heading')).toHaveCount(2);
    await both('nguoi-hoc-thay-loi-nhac', notes, app);
    await notes.getByRole('button', { name: 'Để sau' }).last().click();
    await expect(notes.getByRole('heading')).toHaveCount(1);
    const rename = notes.getByRole('link', { name: 'Đổi tên' });
    if (await rename.count()) await rename.click();
    else await app.goto(`${LEARNER_ORIGIN}/ho-so/ten-hien-thi`);
    await app.getByLabel('Tên hiển thị cho bạn bè').fill('Tên mới của tôi');
    await app.getByRole('button', { name: 'Lưu tên' }).click();
    await expect(app.getByRole('heading', { level: 2, name: 'Tên mới của tôi' })).toBeVisible();

    // Mở lại chi tiết: quản trị thấy người học đã đổi; ảnh vi phạm nặng thì gỡ và người học được báo
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Tài khoản' })).toBeVisible();
    await page.getByRole('searchbox').fill(learner.userId);
    await page.getByRole('button', { name: 'Tìm', exact: true }).click();
    await page.getByRole('button', { name: /Tên mới của tôi/ }).click();
    await expect(page.getByText(/Mạo danh người khác\. Người học đã đổi\./)).toBeVisible();
    await page.getByRole('button', { name: 'Nhắc đổi ảnh' }).click();
    await page.getByRole('button', { name: 'Gỡ ảnh đại diện' }).click();
    await both('tai-khoan-xac-nhan-go-anh', page.getByRole('button', { name: 'Gỡ ảnh', exact: true }));
    await page.getByRole('button', { name: 'Gỡ ảnh', exact: true }).click();
    await expect(page.getByText('Đã gỡ ảnh đại diện.')).toBeVisible();
    expect((await api('/v1/me/avatar', 'GET', undefined, learner.accessToken)).status).toBe(404);
    await app.goto(`${LEARNER_ORIGIN}/ho-so`);
    await expect(notes.getByRole('heading', { name: 'Ảnh đại diện của bạn đã được gỡ' })).toBeVisible();
    await both('nguoi-hoc-duoc-bao-go-anh', notes, app);
    await notes.getByRole('button', { name: 'Đã hiểu' }).click();
    await expect(notes).toHaveCount(0);
    await both('nguoi-hoc-khong-co-loi-nhac', app.getByRole('heading', { level: 1 }), app);
  } finally {
    await context.close();
  }
});

test('support xử lý góp ý được, nhưng không thấy và bị Gateway từ chối báo cáo chat, nhật ký', async ({ page }) => {
  await page.goto(ADMIN_ORIGIN + '/');
  const session = page.waitForResponse((r) => r.url() === GW + '/admin/v1/session' && r.request().method() === 'GET');
  const queues: string[] = [];
  page.on('request', (r) => { if (r.url().startsWith(GW + '/admin/v1/queue')) queues.push(r.url()); });
  await enrollStaff(page, SUPPORT);
  await expect(page.getByRole('heading', { level: 1, name: 'Việc cần làm' })).toBeVisible();
  await expect(page.locator('#ops-nav').getByRole('button', { name: /Cần xử lý/ })).toBeVisible();
  await expect(page.locator('#ops-nav').getByRole('button', { name: /Hệ thống|Bài học|Báo cáo vi phạm/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Đăng xuất' })).toBeVisible();
  await expect.poll(() => queues.length).toBeGreaterThan(0);
  expect(queues.filter((url) => new URL(url).searchParams.get('type') !== 'feedback')).toEqual([]);
  await page.locator('#ops-nav').getByRole('button', { name: /Cần xử lý/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Góp ý' })).toBeVisible();

  // Gọi trực tiếp bằng chính phiên support: không chỉ ẩn nút ở trình duyệt.
  const auth = await (await session).request().headerValue('authorization');
  if (!auth?.startsWith('Bearer ')) throw new Error('Thiếu phiên quản trị trong request của support');
  const path = `/admin/v1/chat/reports/${chat.reportId}`;
  // Chủ dự án chọn 23/12: Hỗ trợ xử lý góp ý và xem tài khoản; báo cáo chat và nhật ký vẫn chỉ owner.
  for (const path of ['/admin/v1/queue?type=feedback', '/admin/v1/users']) {
    expect((await api(path, 'GET', undefined, auth.slice(7))).status).toBe(200);
  }
  for (const response of [
    await api('/admin/v1/audit', 'GET', undefined, auth.slice(7)),
    await api('/admin/v1/queue?type=chat_report', 'GET', undefined, auth.slice(7)),
    await api(path, 'GET', undefined, auth.slice(7)),
    await api(`${path}/resolve`, 'POST', { action: 'dismiss' }, auth.slice(7)),
  ]) {
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('forbidden');
  }
});

test('owner xem snapshot, xác nhận khóa chat và thấy nhật ký xử lý', async ({ page }) => {
  await page.goto(ADMIN_ORIGIN + '/');
  await enrollStaff(page, MODERATOR);
  await expect(page.getByText(/vai trò Chủ app/)).toBeVisible();
  await openNav(page, 'Cần xử lý', 'Báo cáo vi phạm');
  await expect(page.getByRole('heading', { name: 'Báo cáo an toàn' })).toBeVisible();
  await expect(page.getByText('1 báo cáo chưa xử lý')).toBeVisible();
  await page.getByRole('button', { name: /Mới Tin nhắn Quấy rối/ }).click();
  const detail = page.getByRole('article', { name: 'Chi tiết báo cáo' });
  await expect(detail.getByText('Đang xem', { exact: true })).toBeVisible();
  const target = detail.getByRole('listitem').filter({ hasText: 'tin bị báo' });
  await expect(target).toContainText(REPORTED_MESSAGE);
  await expect(detail.getByText(LATER_MESSAGE)).toHaveCount(0);

  // Nội dung bị báo phải nằm dưới nhãn, không đè lên giờ gửi hoặc bị xé nền khi xuống dòng.
  const viewport = page.viewportSize()!;
  for (const width of [320, 390, 1280, 1440]) {
    await page.setViewportSize({ width, height: width < 400 ? 640 : 800 });
    const readable = await target.evaluate((row) => {
      const message = row.querySelector('.body-text')!;
      const tag = row.querySelector('.chip')!;
      const rect = message.getBoundingClientRect();
      return message.getClientRects().length === 1 && rect.top >= tag.getBoundingClientRect().bottom
        && rect.right <= row.getBoundingClientRect().right + 1 && row.scrollWidth <= row.clientWidth + 1;
    });
    expect(readable, `Bản chụp tin nhắn ở ${width}px`).toBe(true);
  }
  await page.setViewportSize(viewport);

  await detail.getByLabel('Thời hạn khóa chat').selectOption('1');
  await detail.getByRole('button', { name: 'Khóa chat…' }).click();
  const dialog = detail.getByRole('alertdialog', { name: 'Xác nhận khóa chat' });
  await expect(dialog).toContainText('1 ngày');
  await dialog.getByRole('button', { name: 'Hủy' }).click();
  await expect(dialog).toHaveCount(0);

  // Sau khi Hủy, con trỏ có thể nằm sát đáy nút vừa hiện lại. Nút không được
  // nhảy lên khỏi con trỏ rồi hạ xuống lặp lại, kể cả khi đã tắt chuyển động.
  const restrict = detail.getByRole('button', { name: 'Khóa chat…' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(0, 0);
  const bounds = (await restrict.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 0.5);
  const positions = await restrict.evaluate(async (button) => {
    const ys = [];
    for (let i = 0; i < 8; i++) {
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
      ys.push(button.getBoundingClientRect().top);
    }
    return ys;
  });
  expect(positions.every((y) => Math.abs(y - bounds.y) < 0.5)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(detail.getByText('Đang xem', { exact: true })).toBeVisible();
  const messages = `/v1/chat/conversations/${chat.conversationId}/messages`;
  expect((await api(messages, 'GET', undefined, chat.reportedToken)).status).toBe(200);

  const liveChat = new WebSocket(`ws://localhost:${GATEWAY_PORT}/ws`);
  let authenticated = false;
  let closedCode: number | undefined;
  liveChat.addEventListener('open', () => {
    liveChat.send(JSON.stringify({ t: 'hello', v: 1, token: chat.reportedToken, build: 0, device: randomUUID() }));
  });
  liveChat.addEventListener('message', ({ data }) => {
    if (typeof data === 'string' && JSON.parse(data).t === 'hello_ok') authenticated = true;
  });
  liveChat.addEventListener('close', ({ code }) => { closedCode = code; });
  try {
    await expect.poll(() => authenticated).toBe(true);
    await detail.getByRole('button', { name: 'Khóa chat…' }).click();
    await dialog.getByRole('button', { name: 'Xác nhận khóa' }).click();
    await expect(detail.getByText('Báo cáo đã đóng: Khóa chat.')).toBeVisible();
    await expect(detail.getByText('Đang bị khóa chat')).toBeVisible();
    await expect.poll(() => closedCode).toBe(4403);
  } finally {
    liveChat.close();
  }
  const blocked = await api(messages, 'POST', textMessage('Tin gửi sau khi bị khóa.'), chat.reportedToken);
  expect(blocked.status).toBe(403);
  expect((await blocked.json()).error).toBe('chat_restricted');
  expect((await api('/v1/preferences', 'GET', undefined, chat.reportedToken)).status).toBe(200);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Báo cáo an toàn' })).toBeVisible();
  await expect(page.getByText('0 báo cáo chưa xử lý')).toBeVisible();
  await page.getByRole('button', { name: /Đã xử lý Tin nhắn Quấy rối/ }).click();
  await expect(detail.getByText('Báo cáo đã đóng: Khóa chat.')).toBeVisible();
  await closeCase(page);
  await openNav(page, 'Hệ thống', 'Lịch sử', 'Nhật ký');
  await expect(page.getByRole('heading', { name: 'Nhật ký quản trị', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Xử lý báo cáo chat', level: 3 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Xem báo cáo chat', level: 3 }).first()).toBeVisible();
});

async function requestImportPreview(page: Page) {
  // Worker và trình duyệt có nhịp riêng. Chờ job kết thúc trước khi kiểm nội dung bảng.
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

test('nhập JSON xem trước từng dòng, lưu nháp đã chọn và xuất unit', async ({ page }) => {
  const shots = process.env.E2E_IMPORT_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  const capture = async (name: string) => {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  };
  const checkExportAlignment = async (version: string, action: string) => {
    const select = (await page.getByLabel(version).boundingBox())!;
    const button = (await page.getByRole('button', { name: action, exact: true }).boundingBox())!;
    expect(select.height).toBe(48);
    expect(button.height).toBe(select.height);
    expect(button.y).toBeCloseTo(select.y);
    expect(button.x).toBeGreaterThan(select.x + select.width);
    expect(button.x + button.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  };
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(ADMIN_ORIGIN + '/');
  await enrollStaff(page, EDITOR);
  await expect(page.getByRole('heading', { name: 'Việc cần làm', level: 1 })).toBeVisible();
  await expect(page.locator('#ops-nav').getByRole('button', { name: /Cần xử lý|Hệ thống/ })).toHaveCount(0);
  await openNav(page, 'Bài học', 'Soạn');
  await expect(navMenu(page).getByRole('button', { name: /^Phát hành/ })).toHaveCount(0);
  await openNav(page, 'Bài học', 'Soạn', 'Nhập & xuất');
  await expect(page.getByText('Chưa có nội dung xem trước')).toBeVisible();
  await checkExportAlignment('Phiên bản nội dung', 'Xuất JSON');
  await capture('01-chon-tep.png');

  const rows = JSON.parse(readFileSync(join(ROOT, 'apps/gateway/test/fixtures/import/words.json'), 'utf8'));
  rows.push({ kind: 'word', doc: { vi: 'quả mận', en: 'plum' } }, {
    kind: 'sentence', doc: {
      level: 1, topic: 'food', translation: 'I eat eggplant.',
      tokens: [{ text: 'cà tím.', tag: 'noun' }, { text: 'Em', tag: 'pronoun' }, { text: 'ăn', tag: 'verb' }],
      accepted: [[1, 2, 0]],
    },
  });
  await page.getByLabel('Tệp nội dung').setInputFiles({ name: 'tu-va-cau.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rows)) });
  await requestImportPreview(page);
  const table = page.getByRole('table', { name: 'Kết quả xem trước' });
  await expect(table.getByText('Cột vi', { exact: true })).toBeVisible();
  await expect(table.getByText('OK · Mục mới', { exact: true })).toHaveCount(4);
  await expect(page.getByText('Sẽ lưu 4 mục: 3 từ, 1 câu', { exact: true })).toBeVisible();
  await table.getByRole('checkbox', { name: 'Chọn dòng 3' }).uncheck();
  await expect(page.getByText('Sẽ lưu 3 mục: 2 từ, 1 câu', { exact: true })).toBeVisible();
  await capture('02-xem-truoc.png');
  await page.getByRole('button', { name: 'Nhận vào nháp', exact: true }).click();
  const result = page.getByRole('region', { name: 'Đã lưu 3 mục vào bản nháp' });
  await expect(result.getByRole('listitem')).toHaveCount(3);
  for (const name of ['Từ: cà tím', 'Từ: quả mận', 'Câu: Em ăn cà tím.']) {
    await expect(result.getByRole('listitem').filter({ hasText: name }).getByText('Bản nháp')).toBeVisible();
  }
  await expect(result.getByText('Các mục này chưa hiện trong app. Vào Kho nội dung để xem và gửi duyệt.')).toBeVisible();
  await capture('03-da-luu-nhap.png');

  await page.setViewportSize({ width: 360, height: 800 });
  await checkExportAlignment('Phiên bản nội dung', 'Xuất JSON');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved 3 items as drafts' })).toBeVisible();
  await checkExportAlignment('Content version', 'Export JSON');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Tiếng Việt', exact: true }).click();
  await page.getByRole('button', { name: 'Đi tới Kho nội dung', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Kho học liệu', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.getByLabel('Tìm nội dung').fill('cà tím');
  await expect(page.getByRole('button', { name: /cà tím.*Nháp/i }).first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Chế độ xem trong trang' }).getByRole('button', { name: 'Lộ trình', exact: true }).click();
  // Trước khi có nhãn, hai nút sắp xếp cũng đọc tên “u1”; chỉ thẻ chủ đề hiển thị mã này.
  await page.getByRole('button').filter({ has: page.getByText('u1', { exact: true }) }).click();
  await checkExportAlignment('Phiên bản nội dung', 'Xuất JSON');
  await page.getByLabel('Phiên bản nội dung').selectOption('approved');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất JSON', exact: true }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('cutit-u1-approved.json');
  expect(JSON.parse(readFileSync((await file.path())!, 'utf8')).unit.id).toBe('u1');
});

test('nhập bảng tính và ZIP, tải mẫu và xem trạng thái tranh, WAV', async ({ page }) => {
  const shots = process.env.E2E_IMPORT_FORMAT_SHOTS;
  const capture = async (name: string) => {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  };
  if (shots) mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(ADMIN_ORIGIN + '/');
  await enrollStaff(page, IMPORT_EDITOR);
  await openNav(page, 'Bài học', 'Soạn', 'Nhập & xuất');
  await expect(page.getByText('Chưa có nội dung xem trước')).toBeVisible();
  await capture('01-chon-tep.png');
  await page.getByLabel('Loại nội dung của tệp mẫu').selectOption('sentence');
  const [, download] = await Promise.all([
    page.waitForResponse(GW + '/admin/v1/content/import/template/sentence.csv').then((response) => {
      expect(response.status(), 'HTTP khi tải mẫu sentence.csv').toBe(200);
    }),
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Tải mẫu CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('sentence.csv');

  const fixtures = join(ROOT, 'apps/gateway/test/fixtures/import');
  const file = page.getByLabel('Tệp nội dung');
  const table = page.getByRole('table', { name: 'Kết quả xem trước' });
  await file.setInputFiles(join(fixtures, 'words.xlsx'));
  await requestImportPreview(page);
  const invalidRow = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '3', exact: true }) });
  await expect(invalidRow.getByText('Cột vi', { exact: true })).toBeVisible();
  await expect(invalidRow.getByText('Giá trị bị thiếu hoặc sai định dạng.', { exact: false })).toBeVisible();
  try {
    await expect(table.getByText('Từ: ổi', { exact: true })).toBeVisible();
  } catch (error) {
    console.error(await table.innerText());
    throw error;
  }
  await capture('02-xem-truoc-xlsx.png');

  await file.setInputFiles(join(fixtures, 'assets.zip'));
  await requestImportPreview(page);
  await expect(table.getByText('Tranh sẽ được duyệt khi nhận.')).toBeVisible();
  await expect(table.getByText('Âm thanh chờ duyệt')).toBeVisible();
  await page.getByRole('button', { name: 'Nhận vào nháp', exact: true }).click();
  const result = page.getByRole('region', { name: 'Đã nhận nội dung' });
  await expect(result.getByRole('listitem')).toHaveCount(3);
  await expect(result.getByRole('listitem').filter({ hasText: 'Âm thanh: cà' }).getByText('Chờ duyệt')).toBeVisible();
  await capture('03-da-nhan-zip.png');
});
