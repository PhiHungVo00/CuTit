// Runs under apps/host-shell ONLY on this PR's disposable machine.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, _android, expect } from '@playwright/test';
import { makeApp } from '../gateway/test/helpers.mjs';
import { createDbProvider, schema } from '../gateway/dist/db/client.js';
import { FcmProvider } from '../gateway/dist/services/push/fcmProvider.js';

const pkg = 'vn.edu.uit.becutit.callqa';
const web = 'http://127.0.0.1:4173';
const adb = (...args) => execFileSync('adb', ['-s', 'emulator-5554', ...args], { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
assert.equal(process.env.APP_FLOW_TEST, 'two-account-avd');
assert.equal(process.env.GITHUB_HEAD_REF, 'qa/two-account-android-calls');
assert.equal(adb('shell', 'getprop', 'ro.kernel.qemu').toString().trim(), '1');
mkdirSync('evidence', { recursive: true });
const shot = async (name) => {
  await delay(500);
  writeFileSync('evidence/' + name + '.png', adb('exec-out', 'screencap', '-p'));
};
// Dumpsys may show an update both in the queue and active list. Count only actual shade keys.
const driver = () => {
  const keys = adb('shell', 'cmd', 'notification', 'list').toString().trim().split('\n');
  return keys.filter(k => k.includes('|' + pkg + '|0|call:')).length;
};
const send = (data) => {
  const encoded = Buffer.from(JSON.stringify(data)).toString('base64url');
  const result = adb('shell', 'am', 'broadcast', '--user', '0', '-n', pkg + '/vn.edu.uit.becutit.call.QaDelivery', '--es', 'testdata', encoded);
  assert.ok(result.toString().includes('result=17'), 'Android rejected the local test envelope');
};
// Use real OAuth signing and HTTP v1 serialization with an ephemeral key. Only transport is local.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const messages = [];
const provider = new FcmProvider({
  type: 'service_account', project_id: 'qa-isolated', client_email: 'fake@qa-isolated.iam.gserviceaccount.com', private_key: privateKey
}, { fetch: async (url, init) => {
  if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'local', expires_in: 3600 }));
  const m = JSON.parse(init.body).message;
  assert.ok(m.token === 'synthetic-device-for-android-ci' && !m.notification && m.data.consentId, 'Invalid envelope');
  console.log('Gateway serialized:', m.data.type);
  send(m.data);
  messages.push(m.data);
  return new Response('{}');
} });
const dbp = createDbProvider({ PGLITE_DIR: 'memory://' });
const app = await makeApp({
  CHAT_ENABLED: 'true', CORS_ORIGIN: 'https://localhost,http://localhost,' + web,
  TURN_PROVIDER: 'none', STUN_URLS: 'disabled', PUSH_PROVIDER: 'none',
  AUTH_LOGIN_SLOWDOWN_MS: '0', AUTH_RATE_LIMIT_PER_MINUTE: '200', RATE_LIMIT_PER_MINUTE: '2000'
}, { db: dbp, push: { provider, retryDelaysMs: [] } });
const db = await dbp.get();
const tokens = () => db.select().from(schema.pushTokens);
const password = 'mat-khau-e2e-9x';
async function api(method, url, user, payload) {
  const res = await app.inject({ method, url, headers: user ? { authorization: 'Bearer ' + user.accessToken } : {}, payload });
  assert.ok(res.statusCode >= 200 && res.statusCode < 300, method + ' ' + url + ': ' + res.statusCode);
  return res.body ? res.json() : undefined;
}
async function learner(username, displayName) {
  const profile = await api('POST', '/v1/auth/register', null, { username, password });
  await api('PUT', '/v1/friends/profile', profile, { displayName });
  await api('PUT', '/v1/me/age', profile, { birthYear: 1990 });
  await api('PUT', '/v1/chat/handle', profile, { handle: username });
  return { ...profile, username };
}
const click = (page, name) => page.getByRole('button', { name, exact: true }).click({ timeout: 16000 });
const visible = locator => expect(locator).toBeVisible({ timeout: 16000 });
async function login(page, origin, username) {
  page.setDefaultTimeout(18000);
  page.on('response', r => { if (r.status() >= 400) console.log('HTTP', r.status(), new URL(r.url()).pathname.split('/').slice(0,3).join('/')); });
  page.on('pageerror', e => console.log('Page error', e.name));
  if (origin === web) await page.goto(web);
  await page.evaluate(() => { localStorage.setItem('becutit.welcome', '1'); });
  if (origin !== web) await page.addInitScript(() => Object.defineProperty(navigator, 'language', { get: () => 'vi-VN' }));
  await page.goto(origin + '/dang-nhap');
  console.log('Login locale', await page.evaluate(() => navigator.language));
  await visible(page.locator('form input[type="password"]'));
  await page.getByLabel(/Tên đăng nhập|Username/).fill(username);
  await page.getByLabel(/^(Mật khẩu|Password)$/, { exact: true }).fill(password);
  await page.locator('form').getByRole('button', { name: /^(Đăng nhập|Sign in)$/, exact: true }).click();
  await expect(page).toHaveURL(/\/ho-so$/, { timeout: 25000 });
}
let browser, device, a, b;
let stage = 'seed';
const step = s => { console.log('Step:', s); stage = s; };
try {
  await app.listen({ host: '127.0.0.1', port: 4000 });
  const lan = await learner('nhom.lan1234', 'Lan');
  const mai = await learner('nhom.mai5678', 'Mai');
  await api('POST', '/v1/friends/requests', lan, { handle: mai.username });
  const { requests } = await api('GET', '/v1/friends/requests', mai);
  await api('POST', '/v1/friends/requests/' + requests[0].id + '/accept', mai);
  step('Lan: sign in in the real web app');
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  a = await browser.newPage({ locale: 'vi-VN', viewport: { width: 410, height: 890 } });
  await login(a, web, lan.username);
  await a.goto(web + '/ban-be');
  await a.getByRole('link', { name: 'Nhắn tin với Mai' }).click();
  await expect(a).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i, { timeout: 16000 });
  step('Mai: sign in in Play Debug on Android 15');
  [device] = await _android.devices({ omitDriverInstall: true });
  const view = await device.webView({ pkg, timeout: 25000 });
  b = await view.page();
  const origin = await b.evaluate(() => location.origin);
  assert.ok(['https://localhost', 'http://localhost'].includes(origin), 'Unexpected WebView origin');
  await login(b, origin, mai.username);
  step('Previous OS permission alone must not enroll Mai');
  await b.goto(origin + '/tin-nhan');
  await visible(b.getByRole('button', { name: /^(Bật thông báo|Turn on)$/, exact: true }));
  console.log('Viewport', await b.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, getComputedStyle(document.body).fontSize]));
  await shot('01-off');
  step('Confirm both header controls in Android WebView');
  for (const target of ['/tin-nhan/moi','/ban-be/tim']) {
    const control = b.locator('.messages-actions a[href="'+target+'"]');
    await visible(control);
    const box = await control.boundingBox();
    const title = await b.locator('#view-title').boundingBox();
    assert.ok(box && title && box.height >= 44 && (box.y >= title.y+title.height || box.x >= title.x+title.width));
    await control.click();
    await expect.poll(() => new URL(b.url()).pathname).toBe(target);
    await b.goto(origin + '/tin-nhan');
    await visible(b.getByRole('button', { name: /^(Bật thông báo|Turn on)$/ }));
  }
  console.log('PASS: both header links visible, separate, correct destinations');
  assert.equal((await tokens()).length, 0);
  step('Opt in through the native app');
  await click(b, /^(Bật thông báo|Turn on)$/);
  await visible(b.getByText(/^(Đang bật trên máy này|On for this device)\.$/, { exact: true }));
  const rows = await tokens();
  assert.ok(rows.length === 1 && rows[0].userId === mai.userId && rows[0].consentId);
  await shot('02-on');
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 10000 }).toBe(true);
  step('Mai sends the app to background');
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await delay(1300);
  const visibility = await b.evaluate(() => [document.visibilityState, document.documentElement.hasAttribute('data-app-background')]);
  console.log('Background after Home: WebView, Activity, serverForeground', visibility, app.realtime.isForeground(mai.userId));
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 9000 }).toBe(false);
  step('Lan starts a voice call from the conversation');
  await click(a, 'Gọi thoại');
  await click(a, 'Bắt đầu gọi');
  await expect.poll(() => messages.filter(x => x.type === 'call').length, { timeout: 13000 }).toBe(1);
  const invitation = messages.find(x => x.type === 'call');
  const [call] = await db.select().from(schema.calls);
  assert.ok(call && call.id === invitation.callId && call.initiatorId === lan.userId && invitation.consentId === rows[0].consentId);
  await a.screenshot({ path: 'evidence/03-web-caller.png' });
  step('One incoming key in Android notification list');
  await expect.poll(driver).toBe(1);
  step('Same invitation delivered twice');
  send(invitation);
  await delay(500);
  console.log('Active Android call keys after duplicate', driver());
  await expect.poll(driver).toBe(1);
  step('Answer on Android notification');
  execFileSync('python3', ['tools/qa-app-calls/answer.py'], { stdio: 'inherit', timeout: 21000 });
  await expect.poll(() => new URL(b.url()).pathname, { timeout: 12000 }).toBe('/goi/' + invitation.callId);
  step('Confirm joining on the same call ID');
  await visible(b.getByRole('button', { name: /^(Vào cuộc gọi|Join call)$/ }));
  await shot('05-ready');
  await b.getByRole('button', { name: /^(Vào cuộc gọi|Join call)$/ }).click();
  const joined = b.getByRole('button', { name: /^(Kết thúc cuộc gọi|End call)$/ });
  const muted = b.getByRole('button', { name: /^(Vào ở chế độ chỉ nghe|Join in listen-only mode)$/ });
  await visible(joined.or(muted));
  if (await muted.isVisible()) {
    console.log('Audio device absent, use explicit listen-only on the AVD');
    await muted.click();
  }
  await visible(joined);
  await expect.poll(async () => {
    const active = (await db.select().from(schema.callParticipants)).filter(x => x.callId === call.id && x.joinedAt && !x.leftAt);
    return active.length === 2 && [lan.userId, mai.userId].every(id => active.some(x => x.userId === id));
  }).toBe(true);
  await shot('06-joined');
  step('Hang up and turn off');
  await click(a, /^(Kết thúc cuộc gọi|End call)$/);
  await expect.poll(async () => !!(await db.select().from(schema.calls))[0]?.endedAt).toBe(true);
  await expect.poll(driver).toBe(0);
  await b.goto(origin + '/tin-nhan');
  await click(b, /^(Tắt thông báo|Turn off)$/);
  await expect.poll(async () => (await tokens()).length).toBe(0);
  await shot('07-disabled');
  step('Reject a late invitation after opt out');
  send({ ...invitation, callId: 'fd919d05-5a2c-4e8e-b08e-46f9b594c353' });
  await delay(1000);
  assert.equal(driver(), 0);
  console.log('PASS: two logins, zero implicit tokens, explicit ON, background notification, same call ID joined by both, hangup, explicit OFF. Synthetic FCM, no audio measurement.');
} catch (error) {
  console.error('Failed at:', stage, error.name, error.message.split('\n')[0].slice(0,160));
  if (b && !b.isClosed()) {
    const info = await b.evaluate(() => [location.pathname.split('/')[1], ...[...document.querySelectorAll('button')].slice(0, 12).map(x => x.textContent?.slice(0, 32))]).catch(() => null);
    console.error('Android route and buttons:', info);
  }
  if (stage.includes('invitation') || stage.includes('notification')) {
    console.log('Active call count', driver());
    adb('shell','cmd','statusbar','expand-notifications');
  }
  if (b && !b.isClosed() && !stage.includes('sign in')) await shot('android-debug').catch(() => {});
  if (a && !a.isClosed() && !stage.includes('sign in')) await a.screenshot({ path: 'evidence/web-debug.png' }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  await device?.close();
  await app.close();
  await dbp.close();
}
