import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { expect, type Locator, type Page } from '@playwright/test';
import { ADMIN_PORT, GATEWAY_PORT, LEARNER_ORIGIN } from '../playwright.config';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const GATEWAY_DIST = join(ROOT, 'apps/gateway/dist');
export const GW = `http://localhost:${GATEWAY_PORT}`;
export const ADMIN_ORIGIN = `http://localhost:${ADMIN_PORT}`;
export const SHOTS = process.env.E2E_SHOTS;

export type StaffRole = 'owner' | 'support' | 'editor' | 'reviewer';

export const hex = (n: number): string => randomBytes(n).toString('hex');

export function makePassword(): string {
  return `Mk-${hex(8)}-Aa1!`;
}

export function createGatewayEnv(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    // Chỉ chuyển biến hệ điều hành cần thiết, tránh dùng DB và dịch vụ của máy chạy test.
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) => /^(path|systemroot|systemdrive|temp|tmp|tmpdir)$/i.test(name)),
    ),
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
    ADMIN_API_RATE_LIMIT_PER_MINUTE: '1000',
    AUTH_LOGIN_SLOWDOWN_MS: '0',
    MAIL_PROVIDER: 'none',
    CORS_ORIGIN: LEARNER_ORIGIN,
    ...extra,
  };
}

export async function waitFor(url: string, attempts = 120): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* chưa lên */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Không lên được: ${url}`);
}

export async function api(
  path: string,
  method: string,
  body?: unknown,
  token?: string,
  extra: Record<string, string> = {},
): Promise<Response> {
  return fetch(GW + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function fixture<T>(path: string, method: string, body?: unknown, token?: string): Promise<T> {
  const response = await api(path, method, body, token);
  if (!response.ok) throw new Error(`Fixture ${method} ${path}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export interface GatewayHarness {
  readonly env: Record<string, string | undefined>;
  readonly password: string;
  readonly invites: Map<string, string>;
  init(): void;
  start(): Promise<void>;
  stop(): Promise<void>;
  waitForSeeded(): Promise<void>;
  grant(username: string, role: StaffRole): void;
  cleanup(): Promise<void>;
}

/**
 * Bộ dựng Gateway/PGlite tạm dùng chung cho các spec e2e quản trị (mô phỏng admin.spec.ts).
 * Lưu ý: PGlite chỉ cho một tiến trình mở DB, nên chỉ gọi `grant()` khi Gateway đang dừng.
 */
export function createGatewayHarness(prefix: string, extraEnv: Record<string, string | undefined> = {}): GatewayHarness {
  const env = createGatewayEnv(extraEnv);
  const password = makePassword();
  const invites = new Map<string, string>();
  let tmp = '';
  let gw: ChildProcess | null = null;

  const stop = async (): Promise<void> => {
    const p = gw;
    gw = null;
    if (!p || p.exitCode !== null) return;
    await new Promise<void>((done) => {
      p.once('exit', () => done());
      p.kill();
    });
  };

  return {
    env,
    password,
    invites,
    init() {
      tmp = mkdtempSync(join(tmpdir(), prefix));
      env.PGLITE_DIR = join(tmp, 'pg');
      env.BLOB_DIR = join(tmp, 'blobs');
      env.BECUTIT_ENV_FILE = join(tmp, 'unused.env');
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });
    },
    start(): Promise<void> {
      if (!tmp) throw new Error('Chưa gọi harness.init()');
      gw = spawn(process.execPath, [join(GATEWAY_DIST, 'index.js')], { cwd: tmp, env, stdio: 'ignore' });
      return waitFor(`${GW}/healthz`);
    },
    stop,
    waitForSeeded(): Promise<void> {
      return waitFor(`${GW}/v1/content/manifest`);
    },
    grant(username: string, role: StaffRole): void {
      if (!tmp) throw new Error('Chưa gọi harness.init()');
      const result = spawnSync(
        process.execPath,
        [join(GATEWAY_DIST, 'scripts/admin-cli.js'), 'create', '--username', username, '--role', role, '--password-stdin'],
        { cwd: tmp, env, encoding: 'utf8', timeout: 60_000, input: `${password}\n` },
      );
      const invite = /[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}/.exec(result.stdout ?? '')?.[0];
      if (result.status !== 0 || !invite) {
        throw new Error(`Không cấp được vai trò ${role} qua admin-cli (exit ${result.status})`);
      }
      invites.set(username, invite);
    },
    async cleanup(): Promise<void> {
      await stop();
      if (tmp) {
        rmSync(tmp, { recursive: true, force: true });
        tmp = '';
      }
    },
  };
}

/** TOTP RFC 6238 (SHA-1, 30 giây, 6 số) từ chuỗi base32 */
export function totp(secret: string, stepOffset = 0): string {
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

/** PNG 24x24 hợp lệ tối thiểu (tạo bằng zlib để có IDAT đúng) */
export function png(): Buffer {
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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled' });
}

export async function enrollStaff(page: Page, username: string, password: string, inviteCode: string): Promise<string> {
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(page.getByRole('heading', { name: 'Đăng ký mã 6 số lần đầu' })).toBeVisible();
  await page.getByLabel('Mã mời').fill(inviteCode);
  await page.getByRole('button', { name: 'Tạo mã QR' }).click();
  await expect(page.getByRole('heading', { name: 'Quét mã QR' })).toBeVisible();
  const secret = (await page.locator('code.secret').textContent())!.trim();
  await page.getByLabel('Mã 6 số').fill(totp(secret));
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByRole('heading', { name: 'Chép 10 mã dự phòng' })).toBeVisible();
  const backup = (await page.locator('ul.codes code').first().textContent())!.trim();
  await expect(page.locator('ul.codes li')).toHaveCount(10);
  await page.getByRole('button', { name: 'Tôi đã lưu' }).click();
  return backup;
}

export async function dismissGuide(page: Page): Promise<void> {
  const guide = page.getByRole('button', { name: 'Bỏ qua', exact: true });
  if (await guide.isVisible()) await guide.click();
}

export async function checkTraceCss(board: Locator): Promise<{ ok: boolean; reason?: string }> {
  const ghost = board.locator('.trace-ghost').first();
  try {
    // Playwright coi <path> thẳng đứng/ngang hoặc chấm (width hoặc height = 0) là hidden.
    await expect(ghost).toBeAttached({ timeout: 10_000 });
  } catch {
    return { ok: false, reason: 'Không thấy nét mờ (.trace-ghost) trong khung tô.' };
  }
  const style = await ghost.evaluate((el) => {
    const computed = getComputedStyle(el);
    return { fill: computed.fill, stroke: computed.stroke };
  });
  if (style.fill !== 'none') return { ok: false, reason: `Nét tô có fill=${style.fill}, mong đợi none.` };
  if (style.stroke === 'none') return { ok: false, reason: 'Nét tô có stroke=none.' };
  return { ok: true };
}
