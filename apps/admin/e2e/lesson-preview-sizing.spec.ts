import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { ADMIN_PORT, GATEWAY_PORT, LEARNER_ORIGIN } from '../playwright.config';

// Gateway and content are real; accounts and credentials are ephemeral local fixtures.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GATEWAY_DIST = join(ROOT, 'apps/gateway/dist');
const GW = `http://localhost:${GATEWAY_PORT}`;
const ADMIN_ORIGIN = `http://localhost:${ADMIN_PORT}`;
const hex = (n: number) => randomBytes(n).toString('hex');
const PW = `Mk-${hex(8)}-Aa1!`;
const SHOTS = process.env.E2E_SHOTS;
const env: Record<string, string | undefined> = {
  // Chỉ chuyển biến hệ điều hành cần thiết, tránh dùng DB và dịch vụ của máy chạy test.
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(path|systemroot|systemdrive|temp|tmp|tmpdir)$/i.test(name))),
  NODE_ENV: 'development',
  PORT: String(GATEWAY_PORT),
  AUTH_REQUIRED: 'true',
  ADMIN_API_ENABLED: 'true',
  ADMIN_ORIGIN,
  ADMIN_MFA_KEY: hex(32),
  ADMIN_JWT_SECRET: hex(32),
  ADMIN_BLOB_URL_SECRET: hex(32),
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

function grant(username: string, role: 'owner' | 'support' | 'editor' | 'reviewer'): void {
  const result = spawnSync(process.execPath, [join(GATEWAY_DIST, 'scripts/admin-cli.js'), 'create', '--username', username, '--role', role, '--password-stdin'], {
    cwd: tmp, env, encoding: 'utf8', timeout: 60_000, input: `${PW}\n`
  });
  const invite = /[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}/.exec(result.stdout ?? '')?.[0];
  if (result.status !== 0 || !invite) throw new Error(`Không cấp được vai trò ${role} qua admin-cli (exit ${result.status})`);
  invites.set(username, invite);
}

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

async function enrollStaff(page: Page, username: string): Promise<string> {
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
  const backup = (await page.locator('ul.codes code').first().textContent())!.trim();
  await expect(page.locator('ul.codes li')).toHaveCount(10);
  await page.getByRole('button', { name: 'Tôi đã lưu' }).click();
  return backup;
}


async function dimensions(control: Locator) {
  return control.evaluate(el => {
    const { width, height } = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return { width, height, edge: parseFloat(css.borderTopWidth), paint: css.backgroundColor };
  });
}

test.beforeAll(async () => {
  test.setTimeout(240_000);
  tmp = mkdtempSync(join(tmpdir(), 'preview-sizing-e2e-'));
  env.PGLITE_DIR = join(tmp, 'pg');
  env.BLOB_DIR = join(tmp, 'blobs');
  env.BECUTIT_ENV_FILE = join(tmp, 'unused.env');
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  await startGateway();
  await waitFor(`${GW}/v1/content/manifest`);
  await stopGateway();
  grant('preview.desktop', 'editor');
  grant('preview.mobile', 'editor');
  await startGateway();
});

test.afterAll(async () => {
  await stopGateway();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

for (const [name, width, height] of [['desktop', 1366, 800], ['mobile', 320, 640]] as const) {
  test(`xem trước a và o: nút dễ chạm, biểu đồ không làm phình khung (${name})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.25, hasTouch: name === 'mobile', locale: 'vi-VN', reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await page.goto(ADMIN_ORIGIN);
      await enrollStaff(page, `preview.${name}`);
      await page.getByRole('button', { name: 'Chủ đề & bài học', exact: true }).click();
      await page.getByRole('button', { name: 'Nguyên âm u0a', exact: true }).click();
      await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
      const dialog = page.getByRole('dialog');
      const preview = dialog.locator('.content-preview');
      await expect(dialog.getByText('Bài tập 1/10', { exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Bài tập sau', exact: true }).click();
      await expect(dialog.getByText('Bài tập 2/10', { exact: true })).toBeVisible();
      const listen = preview.getByRole('button', { name: 'Nghe', exact: true });
      const slow = preview.getByRole('button', { name: 'Nghe chậm', exact: true });
      const skip = preview.getByRole('button', { name: /Không nghe được lúc này/ });
      const controls = [await dimensions(listen), await dimensions(slow), await dimensions(skip)];
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-2.png`) });
      const answer = preview.getByRole('button', { name: 'a', exact: true });
      if (name === 'mobile') await answer.tap();
      else { await answer.focus(); await page.keyboard.press('Enter'); }
      await expect(preview.getByRole('status')).toContainText('Đúng rồi');
      const next = preview.getByRole('button', { name: 'Tiếp →', exact: true });
      const nextDimensions = await dimensions(next);
      await next.scrollIntoViewIfNeeded();
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-2-correct.png`) });
      if (name === 'mobile') await next.tap();
      else { await next.focus(); await page.keyboard.press('Enter'); }
      await expect(dialog.getByText('Bài tập 3/10', { exact: true })).toBeVisible();
      const canvas = preview.locator('canvas[role="img"]');
      await expect(canvas).toBeVisible();
      const sizes = await canvas.evaluate(async el => {
        const sizes: Array<{w:number;h:number;sw:number;cw:number;sh:number}> = [];
        const modal = el.closest('.ops-case')!;
        for (let i=0; i<8; i++) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          const {width:w,height:h}=el.getBoundingClientRect();
          sizes.push({w,h,sw:modal.scrollWidth,cw:modal.clientWidth,sh:modal.scrollHeight});
        }
        return sizes;
      });
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-3.png`) });
      console.log(JSON.stringify({name,controls,nextDimensions,sizes}));
      for (const size of [...controls,nextDimensions]) {
        expect(size.height).toBeGreaterThanOrEqual(44);
        expect(size.width).toBeGreaterThanOrEqual(44);
        expect(size.edge).toBeGreaterThanOrEqual(1);
        expect(size.paint).not.toBe('rgba(0, 0, 0, 0)');
      }
      expect(sizes.every(s => Math.abs(s.h-176)<=1 && s.sw<=s.cw+1)).toBe(true);
      expect(Math.max(...sizes.map(s=>s.sh))-Math.min(...sizes.map(s=>s.sh))).toBeLessThanOrEqual(2);
      await dialog.getByRole('button', { name: 'Bài tập sau', exact: true }).click();
      await expect(dialog.getByText('Bài tập 4/10', { exact: true })).toBeVisible();
    } finally { await context.close(); }
  });
}
