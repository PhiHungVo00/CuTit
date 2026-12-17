// QA-only: run inside this exact app checkout on the disposable GitHub Actions emulator.
// Identity credentials, previews and screenshots are never printed or uploaded.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { _android, expect as defaultExpect } from '@playwright/test';
import { makeApp } from '../gateway/test/helpers.mjs';
import { createDbProvider, schema } from '../gateway/dist/db/client.js';
import { createGoogleIdentityProvider } from '../gateway/dist/providers/identity.js';
import { avatarKeys } from '../gateway/dist/services/blob/avatar.js';

const expect = defaultExpect.configure({ timeout: 15000 });

const SHA = 'ee818c56cc7ec19e70aede8790e28938ba51e93a';
const PKG = 'vn.edu.uit.becutit';
const SERIAL = 'emulator-5554';
const HOST = '127.0.0.1';
const PORT = 4020;
const GATEWAY = 'http://' + HOST + ':' + PORT;
const AUDIENCE = 'cutit-251-local.invalid';
const DISPLAY_NAME = 'An Nhiên';
const EVENT_TITLE = 'Sự kiện thử bảng điểm';
const START = '63423101';
const ACCEPTED_WEBVIEW_ORIGINS = ['https://localhost', 'http://localhost'];
const assert = (value, message) => { if (!value) throw new SmokeFailure(message); };
class SmokeFailure extends Error {}
const adb = (...args) => execFileSync('adb', ['-s', SERIAL, ...args], {
  timeout: 18000, stdio: ['ignore', 'pipe', 'pipe']
}).toString().trim();
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

let phase = 'preflight';
let temp;
let device;
let activePage;
const step = (name) => { phase = name; };

async function api(app, method, url, status, token, payload) {
  // Never attach response bodies, credentials, or arbitrary URLs to assertion output.
  const res = await app.inject({
    method, url,
    headers: token ? { authorization: 'Bearer ' + token } : undefined,
    payload
  });
  assert(res.statusCode === status, 'Gateway ' + method + ' ' + url.replace(/[0-9a-f-]{36}/gi, ':fixture') + ' expected ' + status + '; got ' + res.statusCode);
  return res;
}

async function fixture() {
  const packageRequire = createRequire(new URL('../gateway/package.json', import.meta.url));
  const { eq } = await import(packageRequire.resolve('drizzle-orm'));
  const { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } = await import(packageRequire.resolve('jose'));
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'local-profile-qa', alg: 'RS256', use: 'sig' };
  const subject = 'cu-tit-synthetic-' + randomUUID();
  const groupId = randomUUID();
  const tokenFor = (nonce) => new SignJWT({ nonce, email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setAudience(AUDIENCE).setIssuer('https://accounts.google.com')
    .setSubject(subject).setIssuedAt().setExpirationTime('2m').sign(privateKey);
  const dbp = createDbProvider({ PGLITE_DIR: 'memory://' });
  const blob = join(temp, randomUUID());
  let app;
  try {
    app = await makeApp({
      // The real event pilot also requires the Admin gate. Credentials are
      // freshly generated in RAM for this loopback app; no admin is enrolled.
      ADMIN_API_ENABLED: 'true', ADMIN_ORIGIN: 'http://127.0.0.1:4021',
      ADMIN_MFA_KEY: randomBytes(32).toString('hex'), ADMIN_JWT_SECRET: randomBytes(32).toString('hex'),
      HOST, PORT: '' + PORT, PGLITE_DIR: 'memory://', BLOB_PROVIDER: 'fs', BLOB_DIR: blob,
      CORS_ORIGIN: ACCEPTED_WEBVIEW_ORIGINS.join(','),
      CHAT_ENABLED: 'true', PRIVATE_EVENTS_ENABLED: 'true', PRIVATE_EVENT_SHARING_ENABLED: 'true',
      PRIVATE_EVENTS_GROUP_ID: groupId, AUTH_REQUIRED: 'true',
      AUTH_RATE_LIMIT_PER_MINUTE: '200', RATE_LIMIT_PER_MINUTE: '2000',
      PUSH_PROVIDER: 'none', TURN_PROVIDER: 'none', CONTENT_AI_IMPORT_ENABLED: 'false',
      AUTH_LOGIN_SLOWDOWN_MS: '0'
    }, {
      db: dbp, identity: createGoogleIdentityProvider({
        audiences: [AUDIENCE], keys: createLocalJWKSet({ keys: [jwk] })
      })
    });
    const db = await dbp.get(); // All real migrations, including 0022.
    await app.listen({ host: HOST, port: PORT });
    return { app, db, dbp, eq, tokenFor, groupId, blob };
  } catch (error) {
    await app?.close().catch(() => {});
    await dbp.close().catch(() => {});
    throw error;
  }
}

const sync = async (app, token, events = []) =>
  (await api(app, 'POST', '/v1/sync', 200, token, { events })).json().snapshot;
const meAvatar = (app, token, code) => api(app, 'GET', '/v1/me/avatar', code, token);
const shaAvatar = async (app, token) => sha256((await meAvatar(app, token, 200)).rawPayload);
const ageAndHandle = async (app, who, name, handle) => {
  await api(app, 'PUT', '/v1/friends/profile', 200, who.accessToken, { displayName: name });
  await api(app, 'PUT', '/v1/me/age', 200, who.accessToken, { birthYear: 1990 });
  await api(app, 'PUT', '/v1/chat/handle', 200, who.accessToken, { handle });
};

async function seedEvent(f, owner, spectator) {
  const now = Date.now();
  const startsAt = new Date(now - 90000);
  const endsAt = new Date(now - 30000);
  const publishedAt = new Date(now - 120000);
  const joinedAt = new Date(now - 240000);
  const questions = Array.from({ length: 5 }, () => ({ prompt: 'Từ nào đúng?', options: ['một', 'hai', 'ba'], correct: 0 }));
  const id = randomUUID();
  await f.db.insert(schema.conversations).values({ id: f.groupId, kind: 'group', title: 'Nhóm kiểm thử', lastSeq: 2 });
  await f.db.insert(schema.conversationMembers).values([
    { conversationId: f.groupId, userId: owner.userId, joinedAt, joinedSeq: 0, role: 'member' },
    { conversationId: f.groupId, userId: spectator.userId, joinedAt, joinedSeq: 0, role: 'member' }
  ]);
  await f.db.insert(schema.privateEvents).values({
    id, groupId: f.groupId, title: EVENT_TITLE, state: 'published', version: 1, questions,
    startsAt, endsAt, publishedAt, publishedSeq: 2, expiresAt: new Date(endsAt.getTime() + 86_400_000)
  });
  await f.db.insert(schema.privateEventEntries).values([
    { eventId: id, userId: owner.userId, score: 4 },
    { eventId: id, userId: spectator.userId, score: 3 }
  ]);
  return id;
}

async function openRoute(page, path) {
  await page.evaluate((target) => {
    window.history.pushState(null, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

function observeResponse(page, method, path) {
  const response = page.waitForResponse((res) =>
    res.request().method() === method && res.url() === GATEWAY + path, { timeout: 18000 });
  // Guard against an unhandled timeout if the associated UI action throws first.
  void response.catch(() => {});
  return response;
}
const avatarImage = (page) => page.getByRole('region', { name: 'Ảnh đại diện' }).locator(
  'img[data-profile-photo="true"]'
);
const hashOnScreen = async (image) => {
  await expect(image).toBeVisible();
  return image.evaluate(async (img) => {
    await img.decode();
    const b = await (await fetch(img.src)).arrayBuffer();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)),
      (x) => x.toString(16).padStart(2, '0')).join('');
  });
};

async function makeJpeg(page, color) {
  return page.evaluate((value) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/jpeg', 0.75).split(',')[1];
  }, color);
}

async function launch() {
  // Never reset or drive a device that wasn't created by this dedicated runner.
  assert(adb('shell', 'getprop', 'ro.kernel.qemu') === '1', 'ADB target is not an emulator');
  assert(adb('shell', 'getprop', 'ro.build.version.sdk') === '35', 'Android SDK is not 35');
  assert(adb('shell', 'pm', 'clear', PKG) === 'Success', 'failed to clear only the QA install');
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('shell', 'wm', 'dismiss-keyguard');
  adb('shell', 'am', 'start', '-W', '-n', PKG + '/vn.edu.uit.becutit.MainActivity');
  const view = await device.webView({ pkg: PKG, timeout: 25000 });
  const page = await view.page();
  activePage = page;
  page.setDefaultTimeout(18000);
  // This proves a real Capacitor WebView on Android, not a browser viewport preset.
  await page.waitForFunction(() => window.Capacitor?.getPlatform() === 'android');
  assert(ACCEPTED_WEBVIEW_ORIGINS.includes(new URL(page.url()).origin), 'unexpected app origin');
  console.log('Android WebView viewport: ' + await page.evaluate(() => innerWidth + 'x' + innerHeight));
  const welcome = page.getByRole('button', { name: /Học thử, chưa cần tài khoản/ });
  if (await welcome.isVisible()) await welcome.click();
  // Follow existing e2e convention to avoid first-use tour intercepting unrelated checks.
  await page.evaluate(() => localStorage.setItem('becutit.welcome', '1'));
  return page;
}

async function googleFixture(page, tokenFor) {
  let nativeTokenCalls = 0;
  await page.exposeBinding('issueCuTitQaIdentity251', async ({ page: requester }, nonce) => {
    assert(requester === page, 'unknown synthetic identity requester');
    assert(typeof nonce === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(nonce), 'expected a real Gateway nonce');
    nativeTokenCalls += 1;
    return tokenFor(nonce);
  });
  await page.evaluate((audience) => {
    const cap = window.Capacitor;
    const actual = cap.nativePromise.bind(cap);
    cap.nativePromise = (plugin, method, options) => {
      if (plugin !== 'SocialLogin') return actual(plugin, method, options);
      if (method === 'initialize' && options?.google?.webClientId === audience) return Promise.resolve();
      if (method === 'login' && options?.provider === 'google')
        return window.issueCuTitQaIdentity251(options.options?.nonce).then((idToken) => ({
          provider: 'google', result: { responseType: 'online', idToken }
        }));
      throw new Error('Unexpected synthetic provider method');
    };
    localStorage.setItem('becutit.age-confirmed', '1');
  }, AUDIENCE);
  return () => nativeTokenCalls;
}

async function useVietnamese(page, stage) {
  step('set and verify app language in Settings: ' + stage);
  const origin = new URL(page.url()).origin;
  assert(ACCEPTED_WEBVIEW_ORIGINS.includes(origin), 'unexpected app origin');
  await page.goto(origin + '/cai-dat/ngon-ngu', { waitUntil: 'domcontentloaded', timeout: 18000 });
  await expect(page).toHaveURL(/\/cai-dat\/ngon-ngu$/);
  const vietnamese = page.getByRole('radio', { name: 'Tiếng Việt', exact: true });
  await expect(vietnamese).toBeVisible();
  if (!await vietnamese.isChecked()) {
    await page.locator('.pref-choice label').filter({ hasText: /^Tiếng Việt$/ }).click();
    await expect(page.getByRole('status').filter({ hasText: /^(✓ Đã lưu và đồng bộ|✓ Đã lưu trên máy · chưa đồng bộ được với máy chủ)$/ })).toBeVisible();
  }
  await expect(vietnamese).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  // Browser locale doesn't select app labels; the app's own radio does.
  await openRoute(page, '/ho-so');
  await expect(page).toHaveURL(/\/ho-so$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await expect(page.getByRole('link', { name: 'Chỉnh ảnh đại diện', exact: true })).toBeVisible();
}

async function guestWithAvatar(page, f, strategy) {
  step('load Profile URL in Android WebView: ' + strategy);
  const origin = new URL(page.url()).origin;
  assert(ACCEPTED_WEBVIEW_ORIGINS.includes(origin), 'unexpected app origin');
  // #216 used document navigation on the same Capacitor origin, rather than
  // synthetic popstate during the cold-start React/router mount.
  await page.goto(origin + '/ho-so', { waitUntil: 'domcontentloaded', timeout: 18000 });
  await expect(page).toHaveURL(/\/ho-so$/);
  step('wait for guest Profile avatar edit link: ' + strategy);
  const edit = page.getByRole('link', { name: 'Chỉnh ảnh đại diện' });
  await expect(edit).toBeVisible();
  step('tap profile edit link and wait for chooser route: ' + strategy);
  await edit.click();
  await expect(page).toHaveURL(/\/ho-so\/nhan-vat$/);
  step('wait for avatar artwork to mount: ' + strategy);
  await expect(page.getByRole('img', { name: 'Xem trước nhân vật' })).toBeVisible();
  step('tap visible avatar option and check guest cannot save: ' + strategy);
  // The radio input is intentionally clipped to 1 px. Use the actual tappable label.
  await page.locator('.chibi-avatar-option').filter({ hasText: /^Nữ$/ }).click();
  await expect(page.getByRole('radio', { name: 'Nữ', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Lưu làm ảnh đại diện' })).toBeDisabled();
  console.log('PASS guest can preview but cannot save an avatar on Android: ' + strategy);

  step('native guest recovery indicator and actual sync: ' + strategy);
  await openRoute(page, '/cai-dat/tai-khoan');
  await expect(page.getByTestId('recovery-code')).toBeVisible(); // Don't read or print its contents.
  const syncResponse = observeResponse(page, 'POST', '/v1/sync');
  await page.getByRole('button', { name: 'Đồng bộ ngay', exact: true }).click();
  const synced = await syncResponse;
  assert(synced.status() === 200, 'native guest sync did not finish');
  const token = (await synced.request().headerValue('authorization'))?.replace(/^Bearer /i, '');
  assert(token, 'guest must be authenticated for sync');

  step('seed and verify legacy guest-owned avatar on isolated Gateway: ' + strategy);
  const when = new Date();
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(when);
  const before = await sync(f.app, token, [{ type: 'xp.add', source: 'path', amount: 5, day,
    at: when.toISOString(), clientEventId: randomUUID() }]);
  const [guest] = await f.db.select().from(schema.users).where(f.eq(schema.users.id, before.userId));
  assert(guest?.isGuest === true && before.xp.total === 5, 'fresh guest progress and session are required');
  // Only the isolated server fixture creates legacy guest-owned pixels. The app
  // stays in the documented preview-only mode and does not grant this permission.
  const guestDesign = '70422010';
  const picture = await makeJpeg(page, '#915130');
  await api(f.app, 'PUT', '/v1/me/avatar', 204, token, { image: picture, chibi: guestDesign });
  const hash = await shaAvatar(f.app, token);
  assert(hash === sha256(Buffer.from(picture, 'base64')), 'legacy guest image fixture did not round trip');
  const [recipe] = await f.db.select().from(schema.profileChibis).where(f.eq(schema.profileChibis.userId, guest.id));
  assert(recipe?.design === guestDesign && guestDesign !== START, 'test designs must be distinct');
  return { token, id: guest.id, hash };
}

async function mergeThroughApp(page, f, strategy, guest, owner) {
  const countCalls = await googleFixture(page, f.tokenFor);
  await openRoute(page, '/dang-nhap');
  const link = observeResponse(page, 'POST', '/v1/me/identities/google');
  await page.getByRole('button', { name: 'Tiếp tục với Google', exact: true }).click();
  const linkResponse = await link;
  assert(linkResponse.status() === 200 && (await linkResponse.json()).status === 'needs_merge',
    'real Gateway did not issue a fresh merge ticket');
  const choice = strategy === 'merge' ? 'Gộp tiến độ máy này vào tài khoản' : 'Chỉ dùng tiến độ của tài khoản';
  const result = observeResponse(page, 'POST', '/v1/me/merge');
  await page.getByRole('button', { name: choice, exact: true }).click();
  const res = await result;
  assert(res.status() === 200 && countCalls() === 1, 'emulator merge or provider fixture failed');
  assert(res.request().postDataJSON()?.strategy === strategy, 'wrong merge choice reached Gateway');
  const body = await res.json();
  assert(body.userId === owner.userId && body.isGuest === false, 'merge did not return destination session');
  await expect(page).toHaveURL(/\/ho-so$/);
  assert((await sync(f.app, body.accessToken)).xp.total === (strategy === 'merge' ? 5 : 0),
    'merged or discarded progress has the wrong total');
  await meAvatar(f.app, guest.token, 401);
  assert((await f.db.select().from(schema.profileChibis).where(f.eq(schema.profileChibis.userId, guest.id))).length === 0,
    'guest recipe was not removed');
  for (const key of avatarKeys(guest.id)) {
    assert(!await appFileExists(join(f.blob, key)), 'old guest avatar blob remains');
  }
  return body.accessToken;
}

async function appFileExists(path) {
  try { await access(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function assertSharing(page, f, owner, actor) {
  const observerName = 'Bình Minh';
  const username = 'qa.' + randomBytes(5).toString('hex');
  const password = 'qa-' + randomUUID();
  const observer = (await api(f.app, 'POST', '/v1/auth/register', 200, undefined, { username, password })).json();
  await ageAndHandle(f.app, observer, observerName, username);
  await ageAndHandle(f.app, owner, DISPLAY_NAME, 'qa.' + randomBytes(5).toString('hex'));
  const id = await seedEvent(f, owner, observer);
  const board = '/v1/private-events/' + id + '/board-v3';
  const pref = '/v1/private-events/' + id + '/sharing-v3';
  const getPeer = async () => {
    const r = await api(f.app, 'GET', board, 200, observer.accessToken);
    assert(r.headers['cache-control'] === 'private, no-store', 'board must not be cached');
    const row = r.json().standings.find((v) => !v.mine);
    assert(row?.score === 4, 'hiding identity must preserve standings');
    return row;
  };
  await api(f.app, 'GET', board, 401);
  await api(f.app, 'GET', '/v1/users/' + owner.userId + '/avatar', 404, observer.accessToken);
  assert((await getPeer()).identity === null, 'event must start private');
  const prefs = '/cai-dat/quyen-rieng-tu?muc=bang-diem';
  const share = async (show) => {
    const turn = observeResponse(page, 'POST', pref);
    await page.getByRole('button', { name: show ? 'Chia sẻ tên và chibi' : 'Ẩn tên và chibi', exact: true }).click();
    assert((await turn).status() === 200, 'sharing change not accepted');
  };
  await openRoute(page, prefs);
  await expect(page.getByRole('heading', { name: 'Người khác thấy gì' })).toBeVisible();
  await expect(page.getByText(DISPLAY_NAME, { exact: true })).toBeVisible();
  await share(true);
  const shown = (await getPeer()).identity;
  assert(shown?.name === DISPLAY_NAME && shown?.avatar === START, 'wrong identity or recipe after opting in');
  const original = (await meAvatar(f.app, actor, 200)).rawPayload.toString('base64');
  await api(f.app, 'PUT', '/v1/me/avatar', 204, actor, { image: await makeJpeg(page, '#51964e') });
  assert((await getPeer()).identity?.avatar === null, 'uploaded photo must not be a board avatar');
  await api(f.app, 'PUT', '/v1/me/avatar', 204, actor, { image: original, chibi: START });
  assert((await getPeer()).identity?.avatar === START, 'subsequent Profile changes must reach the board');
  await share(false);
  assert((await getPeer()).identity === null, 'opting out must revoke immediately');
  await share(true); // Show once in the observer's WebView, then revoke with the board still mounted.
  await openRoute(page, '/cai-dat/tai-khoan');
  const logout = observeResponse(page, 'POST', '/v1/auth/logout');
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  const logoutResponse = await logout;
  assert(logoutResponse.status() === 204, 'logout API did not finish');
  const { refreshToken } = logoutResponse.request().postDataJSON();
  await api(f.app, 'POST', '/v1/auth/refresh', 401, undefined, { refreshToken });
  await expect(page).toHaveURL(/\/$/);
  await useVietnamese(page, 'signed out before observer password login');
  await openRoute(page, '/dang-nhap');
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.locator('form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/ho-so$/);
  await expect(page.getByRole('region', { name: 'Ảnh đại diện' })).toBeVisible();
  await useVietnamese(page, 'observer after password login');
  await expect(avatarImage(page)).toHaveCount(0);
  await openRoute(page, prefs);
  await expect(page.getByText(observerName, { exact: true })).toBeVisible();
  await expect(page.getByText(DISPLAY_NAME, { exact: true })).toHaveCount(0);
  await openRoute(page, '/ban-be');
  await page.getByRole('heading', { name: 'Bảng điểm', exact: true }).scrollIntoViewIfNeeded();
  const standings = page.getByRole('list', { name: 'Bảng điểm', exact: true });
  const sharedName = standings.getByText(DISPLAY_NAME, { exact: true });
  await expect(sharedName).toBeVisible();
  const portrait = standings.getByRole('listitem').filter({ hasText: DISPLAY_NAME }).locator('img');
  await expect(portrait).toHaveAttribute('src', /^blob:/);
  assert(await portrait.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; }),
    'native observer could not decode the shared chibi');
  // A separate session updates consent while the spectator stays on the actual board.
  const ownerChoices = (await api(f.app, 'GET', '/v1/private-events/sharing-v3', 200, owner.accessToken)).json();
  const choice = ownerChoices.events.find((event) => event.id === id);
  assert(choice?.mode === 'profile', 'new account session unexpectedly changed consent');
  await api(f.app, 'POST', pref, 200, owner.accessToken, { revision: choice.revision, showProfile: false });
  await expect(sharedName).toHaveCount(0);
  await expect(standings.getByText('4/5', { exact: true })).toBeVisible();
}

async function run(strategy) {
  step('build fixture: ' + strategy);
  const f = await fixture();
  try {
    step('launch installed app on Android: ' + strategy);
    const page = await launch();
    await useVietnamese(page, 'fresh guest ' + strategy);
    const guest = await guestWithAvatar(page, f, strategy);
    step('prepare separate destination: ' + strategy);
    const { nonce } = (await api(f.app, 'GET', '/v1/auth/nonce', 200)).json();
    const owner = (await api(f.app, 'POST', '/v1/auth/google', 200, undefined, {
      nonce, idToken: await f.tokenFor(nonce)
    })).json();
    assert(owner.userId !== guest.id, 'fixture must have two accounts');
    let expected;
    if (strategy === 'merge') {
      await api(f.app, 'PUT', '/v1/me/avatar', 204, owner.accessToken, {
        image: await makeJpeg(page, '#405f77'), chibi: START
      });
      expected = await shaAvatar(f.app, owner.accessToken);
      assert(expected !== guest.hash, 'guest and destination avatar must differ');
    }
    step('real account merge and old-session revocation: ' + strategy);
    const actor = await mergeThroughApp(page, f, strategy, guest, owner);
    await useVietnamese(page, 'merged destination ' + strategy);
    if (strategy === 'merge') {
      step('destination avatar retained');
      assert(await shaAvatar(f.app, actor) === expected, 'merge overwrote the destination avatar');
      assert(await hashOnScreen(avatarImage(page)) === expected, 'wrong destination avatar in Android WebView');
      step('event opt-in, uploaded photo exclusion, revocation and switch');
      await assertSharing(page, f, owner, actor);
    } else {
      step('empty destination remains empty');
      await meAvatar(f.app, actor, 404);
      await expect(avatarImage(page)).toHaveCount(0);
      const recipe = await f.db.select().from(schema.profileChibis).where(f.eq(schema.profileChibis.userId, owner.userId));
      assert(recipe.length === 0, 'empty destination inherited a chibi');
    }
    console.log('PASS Android 35 WebView: ' + strategy + ' + destination/guest isolation');
  } finally {
    await f.app.close();
    await f.dbp.close();
  }
}

try {
  assert(process.env.GITHUB_ACTIONS === 'true' && process.env.QA_PROFILE251 === '1' &&
    process.env.GITHUB_HEAD_REF === 'qa/android35-profile251' &&
    process.env.GITHUB_BASE_REF === 'qa/android35-profile251-base', 'not the dedicated pull request');
  assert(process.env.QA_APP_SHA === SHA && execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() === SHA,
    'Android binary and Gateway must come from the exact approved SHA');
  assert(adb('shell', 'getprop', 'ro.kernel.qemu') === '1' && adb('shell', 'getprop', 'ro.build.version.sdk') === '35',
    'expected the isolated API 35 emulator');
  const devices = await _android.devices({ omitDriverInstall: true });
  assert(devices.length === 1 && devices[0].serial() === SERIAL, 'unexpected ADB devices');
  device = devices[0];
  temp = await mkdtemp(join(process.env.RUNNER_TEMP, 'profile251-db-'));
  await run('merge');
  await run('discard_device');
  console.log('PASS API 35 exact head: ' + SHA);
} catch (error) {
  // No raw Playwright/server errors, trace, recovery codes, tokens or user data.
  console.error('FAIL: ' + phase + (error instanceof SmokeFailure ? ' (' + error.message + ')' :
    error?.name === 'TimeoutError' ? ' (TimeoutError)' : ' (driver/runtime error)'));
  if (activePage && !activePage.isClosed()) {
    const safeProbe = activePage.evaluate(() => {
      const paths = ['/', '/ho-so', '/ho-so/nhan-vat', '/cai-dat/tai-khoan', '/dang-nhap',
        '/cai-dat/quyen-rieng-tu', '/cai-dat/ngon-ngu', '/ban-be'];
      const visible = (node) => node.getClientRects().length > 0 &&
        getComputedStyle(node).visibility === 'visible';
      const counts = (selector) => {
        const nodes = [...document.querySelectorAll(selector)];
        return [nodes.length, nodes.filter(visible).length];
      };
      return { route: paths.includes(location.pathname) ? location.pathname : 'other',
        viewport: [innerWidth, innerHeight], ready: document.readyState,
        rootMounted: Boolean(document.querySelector('#root')?.childElementCount),
        dialogs: counts('dialog[open]'), editLinks: counts('a[href="/ho-so/nhan-vat"]'),
        chooser: counts('.chibi-avatar'), options: counts('.chibi-avatar-option'),
        language: ['vi','en'].includes(document.documentElement.lang) ? document.documentElement.lang : 'other',
        selectedLanguage: ['vi','en'].find(l => document.querySelector('input[name="uilang"][value="' + l + '"]:checked')) ?? 'unknown' };
    }).catch(() => null);
    const diagnostic = await Promise.race([safeProbe, new Promise(resolve => {
      setTimeout(() => resolve(null), 2000).unref();
    })]);
    console.error('Safe UI probe: ' + JSON.stringify(diagnostic));
  }
  process.exitCode = 1;
} finally {
  try { await device?.close(); }
  finally { if (temp) await rm(temp, { recursive: true, force: true }); }
}
