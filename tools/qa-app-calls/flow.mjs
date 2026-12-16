// Runs under apps/host-shell ONLY on this PR's disposable machine.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, _android, expect } from '@playwright/test';
import { makeApp } from '../gateway/test/helpers.mjs';
import { createDbProvider, schema } from '../gateway/dist/db/client.js';
import { buildCallPayload } from '../gateway/dist/services/push/payload.js';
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
  assert.ok(!Object.keys(m.data).some(x=>/avatar|photo|fromId|peerId|senderId|userId/i.test(x)), 'no photo or peer IDs in push');
  console.log('Gateway serialized:', m.data.type);
  send(m.data);
  messages.push(m.data);
  return new Response('{}');
} });
const dbp = createDbProvider({ PGLITE_DIR: 'memory://' });
const app = await makeApp({
  BLOB_DIR: mkdtempSync(join(tmpdir(), 'qa-avatar-')), CHAT_ENABLED: 'true', CORS_ORIGIN: 'https://localhost,http://localhost,' + web,
  TURN_PROVIDER: 'none', STUN_URLS: 'stun:127.0.0.1:3478', PUSH_PROVIDER: 'none',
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
  page.on('response', r => { if (r.status() >= 400) console.log('HTTP', r.status(), new URL(r.url()).pathname.includes('/avatar') ? 'avatar' : 'other'); });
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
  const { entries } = JSON.parse(readFileSync('apps/gateway/drizzle/meta/_journal.json', 'utf8'));
  assert.deepEqual(entries.slice(18, 20).map(x => x.tag), ['0018_private_event_previews', '0019_push_opt_in']);
  const probes = await db.select({ event: schema.privateEventPreviews.eventId }).from(schema.privateEventPreviews).limit(1);
  const enrolled = await db.select({ consent: schema.pushTokens.consentId }).from(schema.pushTokens).limit(1);
  assert.deepEqual([probes, enrolled], [[], []]);
  console.log('PASS: isolated Database after 0018 and 0019, no existing tokens or preview data');
  await app.listen({ host: '127.0.0.1', port: 4000 });
  const lan = await learner('nhom.lan1234', 'Lan');
  const mai = await learner('nhom.mai5678', 'Mai');
  const portrait = readFileSync('packages/ui/assets/cutit/cutit-chan-dung.webp');
  const hash = createHash('sha256').update(portrait).digest('hex');
  await api('PUT', '/v1/me/avatar', lan, { image: portrait.toString('base64') });
  const canSee = async () => app.inject({
    method: 'GET', url: '/v1/users/' + lan.userId + '/avatar', headers: { authorization: 'Bearer ' + mai.accessToken }
  });
  assert.equal((await canSee()).statusCode, 404, 'not yet friends');
  await api('POST', '/v1/friends/requests', lan, { handle: mai.username });
  const { requests } = await api('GET', '/v1/friends/requests', mai);
  await api('POST', '/v1/friends/requests/' + requests[0].id + '/accept', mai);
  const photo = await canSee();
  assert.equal(photo.statusCode, 200);
  assert.equal(createHash('sha256').update(photo.rawPayload).digest('hex'), hash);
  const avatar = async label => {
    const img = b.locator('.call-stage .av img').first();
    await visible(img);
    const matches = await img.evaluate(async (node, hash) => {
      await node.decode();
      if (!node.src.startsWith('blob:') || !node.naturalWidth || !node.naturalHeight) return false;
      const raw = await (await fetch(node.src)).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
      return Array.from(digest, x => x.toString(16).padStart(2, '0')).join('') === hash;
    }, hash);
    assert.ok(matches, 'wrong caller avatar or non-private source');
    console.log('PASS: decoded authenticated avatar bytes match,', label);
  };
  step('Caller: sign in in the real web app');
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  a = await browser.newPage({ locale: 'vi-VN', viewport: { width: 410, height: 890 } });
  await login(a, web, lan.username);
  await a.goto(web + '/ban-be');
  await a.getByRole('link', { name: 'Nhắn tin với Mai' }).click();
  await expect(a).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i, { timeout: 16000 });
  step('Callee: sign in in Play Debug on Android 15');
  [device] = await _android.devices({ omitDriverInstall: true });
  const view = await device.webView({ pkg, timeout: 25000 });
  b = await view.page();
  const origin = await b.evaluate(() => location.origin);
  assert.ok(['https://localhost', 'http://localhost'].includes(origin), 'Unexpected WebView origin');
  await login(b, origin, mai.username);
  step('Previous OS permission alone must not enroll Callee');
  await b.goto(origin + '/tin-nhan');
  await visible(b.getByRole('button', { name: /^(Bật thông báo|Turn on)$/, exact: true }));
  console.log('Viewport', await b.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, getComputedStyle(document.body).fontSize]));
  const inboxScreen = async name => {
    const first = b.locator('.conv-list .row-link').first();
    await visible(first);
    await shot(name);
    const bounds = await first.evaluate(el => {
      const { top, bottom, left, width } = el.getBoundingClientRect();
      const at = y => el.contains(document.elementFromPoint(left + width / 2, y));
      return { top, bottom, topExposed: at(top + 2), centerExposed: at((top + bottom) / 2), bottomExposed: at(bottom - 2) };
    });
    console.log('Inbox geometry:', name, JSON.stringify(bounds));
    if (name === '01-off') {
      // Large-text layout probe inside WebView, not a device-wide font or user setting.
      const rootSize = await b.evaluate(() => getComputedStyle(document.documentElement).fontSize);
      const sizeProbe = await b.addStyleTag({ content: ':root{font-size:' + (1.25 * parseFloat(rootSize)) + 'px!important}' });
      try {
        const enlarged = await first.evaluate(async el => {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const box = el.getBoundingClientRect();
          const center = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return {
            root: getComputedStyle(document.documentElement).fontSize, centerExposed: el.contains(center),
            withinWidth: box.left >= 0 && box.right <= innerWidth + 1, top: box.top, bottom: box.bottom,
          };
        });
        console.log('Inbox scrolled, root text 125%:', JSON.stringify(enlarged));
        await shot('01-off-text-125');
      } finally {
        await sizeProbe.evaluate(el => el.remove());
        await first.evaluate(el => {
          for (let node = el.parentElement; node; node = node.parentElement) node.scrollTop = 0;
        });
      }
    }
  };
  await inboxScreen('01-off');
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
  await inboxScreen('02-on');
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 10000 }).toBe(true);
  step('Callee sends the app to background');
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await delay(1300);
  const visibility = await b.evaluate(() => [document.visibilityState, document.documentElement.hasAttribute('data-app-background')]);
  console.log('Background after Home: WebView, Activity, serverForeground', visibility, app.realtime.isForeground(mai.userId));
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 9000 }).toBe(false);
  const conversation = a.url();
  // Observe the browser's real WebRTC transport, without altering SDP, ICE or microphone tracks.
  async function observeRtc(page) {
    await page.evaluate(() => {
      if (window.qaPeer) return;
      window.qaPeer = [];
      const old = RTCPeerConnection.prototype.setRemoteDescription;
      RTCPeerConnection.prototype.setRemoteDescription = function(...args) {
        if (!window.qaPeer.includes(this)) window.qaPeer.push(this);
        return Reflect.apply(old, this, args);
      };
    });
  }
  const rtcStats = page => page.evaluate(async () => {
    const pc = window.qaPeer?.at(-1);
    if (!pc) return { state: 'waiting' };
    const stats = [...(await pc.getStats()).values()];
    const data = type => stats.find(x => x.kind === 'audio' && x.type === type);
    return { state: pc.connectionState, received: data('inbound-rtp')?.packetsReceived || 0, sent: data('outbound-rtp')?.packetsSent || 0 };
  });
  const banner = () => b.locator('button[role=status]');
  async function noCallMirror(context) {
    assert.equal(await banner().count(), 0, 'a generic alert covered ' + context);
    assert.equal(driver(), 0, 'a native alert outlived ' + context);
    console.log('PASS: no native or generic duplicate after', context);
  }
  async function callAndAnswer(cold) {
    const label = cold ? 'cold' : 'warm';
    const before = messages.filter(x => x.type === 'call').length;
    if (new URL(a.url()).pathname !== new URL(conversation).pathname) await a.goto(conversation);
    await observeRtc(a);
    step('Caller starts a voice call from the conversation');
    await click(a, 'Gọi thoại');
    await click(a, 'Bắt đầu gọi');
    await expect.poll(() => messages.filter(x => x.type === 'call').length, { timeout: 13000 }).toBe(before + 1);
    const invitation = messages.filter(x => x.type === 'call').at(-1);
    const call = (await db.select().from(schema.calls)).find(x => x.id === invitation.callId);
    assert.ok(call && call.id === invitation.callId && call.initiatorId === lan.userId && invitation.consentId === rows[0].consentId);
    await a.screenshot({ path: 'evidence/03-web-caller-' + label + '.png' });
    step('One incoming key in Android notification list');
    await expect.poll(driver).toBe(1);
    step('Same invitation delivered twice');
    send(invitation);
    await delay(500);
    console.log('Active Android call keys after duplicate', driver());
    await expect.poll(driver).toBe(1);
    step('Answer on Android notification');
    execFileSync('python3', ['tools/qa-app-calls/answer.py', label], { stdio: 'inherit', timeout: 21000 });
    if (cold) {
      [device] = await _android.devices({ omitDriverInstall: true });
      b = await (await device.webView({ pkg, timeout: 25000 })).page();
      b.setDefaultTimeout(18000);
    }
    await expect.poll(() => new URL(b.url()).pathname, { timeout: 12000 }).toBe('/goi/' + invitation.callId);
    step('Confirm joining on the same call ID');
    await visible(b.getByRole('button', { name: /^(Vào cuộc gọi|Join call)$/ }));
    await observeRtc(b);
    await visible(b.getByRole('heading', { name: 'Lan', exact: true }));
    assert.equal(new URL(b.url()).search, '', 'no caller details in the Android action URL');
    const bar = await b.locator('.call-prep .stage-bar').boundingBox();
    assert.ok(bar && bar.y >= 0 && bar.y + bar.height <= await b.evaluate(() => innerHeight) + 1, 'call controls outside viewport');
    console.log('PASS: correct peer in preparation, no identity in URL, control bar fits', label);
    await avatar('prepare ' + label);
    await shot('05-ready-' + label);
    await noCallMirror('answer ' + label);
    await b.getByRole('button', { name: /^(Vào cuộc gọi|Join call)$/ }).click();
    step('Handle separate Android nearby devices permission: ' + label);
    execFileSync('python3', ['tools/qa-app-calls/permission.py', cold ? 'allow' : 'deny'], { stdio: 'inherit', timeout: 21000 });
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
    step('Callee and caller both show the right live person');
    await visible(a.getByRole('heading', {name:'Mai',exact:true}));
    await visible(b.getByRole('heading', { name: 'Lan', exact: true }));
    await visible(a.getByText('Đang trong cuộc gọi', { exact: true }));
    await visible(b.getByText(/^(Đang trong cuộc gọi|In a call)$/, { exact: true }));
    await avatar('connected ' + label);
    await shot('06-joined-' + label);
    await a.screenshot({path:'evidence/06-web-joined-' + label + '.png'});
    let rtc;
    for (let i=0;i<20;i++) {
      rtc = await Promise.all([rtcStats(a),rtcStats(b)]);
      if (rtc.every(x => x.state === 'connected' && x.received > 0 && x.sent > 0)) break;
      await delay(500);
    }
    console.log('WebRTC caller and callee transport', label, JSON.stringify(rtc));
    assert.ok(rtc.every(x => x.state === 'connected' && x.received > 0 && x.sent > 0), 'expected bidirectional WebRTC packets');
    step('Hang up');
    await click(a, /^(Kết thúc cuộc gọi|End call)$/);
    await expect.poll(async () => !!(await db.select().from(schema.calls)).find(x => x.id === call.id)?.endedAt).toBe(true);
    await expect.poll(driver).toBe(0);
    send(invitation);
    await delay(500);
    await noCallMirror('late delivery after hangup');

    console.log('PASS:', label, 'start, one invitation, Answer, same call ID joined by both, hangup');
  }
  await callAndAnswer(false);
  const reordered = { ...messages.filter(x => x.type === 'call').at(-1), callId: '05797f5c-4fea-4a13-9131-d20828012139' };
  send({ type: 'call_end', callId: reordered.callId, consentId: reordered.consentId });
  send(reordered);
  await delay(500);
  await noCallMirror('early cancel');
  send({ ...reordered, callId: randomUUID(), consentId: randomUUID() });
  await delay(500);
  await noCallMirror('unrecognized consent');
  console.log('PASS: earlier cancellation prevents a late alert');
  step('While Callee is in front: one in-app invitation, no background push');
  await b.goto(origin + '/tin-nhan');
  await visible(b.getByRole('button', { name: /^(Tắt thông báo|Turn off)$/ }));
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 12000 }).toBe(true);
  // Reuse only this test owner's active grant; unrelated foreground banners still work.
  send({ type: 'friend', title: 'QA', body: 'QA friend', consentId: reordered.consentId });
  await visible(banner().getByText('QA friend', { exact: true }));
  send({ type: 'msg', cid: reordered.cid, title: 'QA', body: 'QA message', consentId: reordered.consentId });
  await visible(banner().getByText('QA message', { exact: true }));
  await expect.poll(() => banner().count(), { timeout: 9000 }).toBe(0);
  console.log('PASS: non-call friend and chat foreground banners preserved');
  const pushedBefore = messages.filter(x => x.type === 'call').length;
  await a.goto(conversation);
  await click(a, 'Gọi thoại');
  await click(a, 'Bắt đầu gọi');
  await visible(b.getByRole('alertdialog').getByRole('heading', { name:'Lan', exact:true }));
  await avatar('in-app invite');
  await shot('07-in-app');
  assert.equal(await b.getByRole('alertdialog').count(), 1);
  await noCallMirror('single foreground invitation');
  await delay(2200);
  assert.equal(driver(), 0);
  assert.equal(messages.filter(x => x.type === 'call').length, pushedBefore);
  await click(b, /^(Decline|Từ chối)$/);
  await expect.poll(async () => (await db.select().from(schema.calls)).every(x=>!!x.endedAt)).toBe(true);
  console.log('PASS: active WebView received one invitation without a system notification, then declined');
  step('Accept in-app and verify only the opaque call and kind are in the address');
  await a.goto(conversation);
  await click(a, 'Gọi thoại');
  await click(a, 'Bắt đầu gọi');
  await visible(b.getByRole('alertdialog').getByRole('heading', { name:'Lan', exact:true }));
  const foreground = (await db.select().from(schema.calls)).find(x => !x.endedAt);
  assert.ok(foreground && foreground.initiatorId === lan.userId);
  await click(b, /^(Trả lời|Answer|Accept)$/);
  await expect.poll(() => new URL(b.url()).pathname, { timeout: 12000 }).toBe('/goi/' + foreground.id);
  await visible(b.getByRole('button', { name: /^(Vào cuộc gọi|Join call)$/ }));
  await visible(b.getByRole('heading', { name: 'Lan', exact: true }));
  assert.equal(new URL(b.url()).search, '?video=0');
  await avatar('foreground answer');
  await shot('08-foreground-ready');
  await click(a, /^(Kết thúc cuộc gọi|End call)$/);
  await expect.poll(async () => (await db.select().from(schema.calls)).every(x=>!!x.endedAt)).toBe(true);
  await b.goto(origin + '/tin-nhan');
  await visible(b.getByRole('button', { name: /^(Tắt thông báo|Turn off)$/ }));
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 12000 }).toBe(true);
  step('Cold start: Home then Android kills background process, not force-stop');
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 12000 }).toBe(false);
  await device.close();
  device = b = undefined;
  const alive = () => {
    try { return adb('shell','pidof',pkg).toString().trim().length > 0; }
    catch (e) { if (e.status === 1) return false; throw e; }
  };
  await delay(2000);
  for (let i=0; i<5 && alive(); i++) {
    adb('shell','am','kill','--user','0',pkg);
    await delay(1500);
  }
  assert.equal(alive(), false, 'Android did not reclaim the background app');
  await expect.poll(() => app.realtime.isOnline(mai.userId)).toBe(false);
  console.log('PASS: no process and no live socket before call');
  // Keep the original DM outside the default inbox page during cold launch.
  const original = messages.filter(x => x.type === 'call').at(-1).cid;
  assert.ok(original);
  const extra = await db.insert(schema.conversations).values(
    Array.from({ length: 40 }, (_, i) => ({ kind: 'group', title: 'QA ' + (i + 1), createdBy: mai.userId }))
  ).returning({ id: schema.conversations.id });
  await db.insert(schema.conversationMembers).values(
    extra.map(({ id }) => ({ conversationId: id, userId: mai.userId, role: 'owner' }))
  );
  const firstPage = await api('GET', '/v1/chat/conversations', mai);
  assert.equal(firstPage.conversations.length, 40);
  assert.ok(firstPage.nextCursor && !firstPage.conversations.some(c => c.id === original));
  console.log('PASS: interrupted conversation outside first 40 entries, cold acceptance must use the authorized exact lookup');
  await callAndAnswer(true);
  step('Verify standard notification labels in both languages and call kinds');
  // Isolated rendering checks only: no video call, camera permission or network push.
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 12000 }).toBe(false);
  for (const locale of ['vi', 'en']) for (const kind of ['voice', 'video']) {
    const callId = randomUUID();
    const data = buildCallPayload({ callId, kind, fromName: 'Lan' }, { locale }).data;
    send({ ...data, consentId: rows[0].consentId });
    await expect.poll(driver).toBe(1);
    execFileSync('python3', ['tools/qa-app-calls/answer.py', 'preview', locale, kind], { stdio: 'inherit', timeout: 30000 });
    send({ type: 'call_end', callId, consentId: rows[0].consentId });
    await expect.poll(driver).toBe(0);
    await delay(700);
  }
  adb('shell', 'am', 'start', '-W', '-n', pkg + '/vn.edu.uit.becutit.MainActivity');
  step('Stop alerts from the app');
  const invitation = messages.filter(x => x.type === 'call').at(-1);
  await b.goto(origin + '/tin-nhan');
  await expect.poll(() => app.realtime.isForeground(mai.userId), { timeout: 12000 }).toBe(true);
  await click(b, /^(Tắt thông báo|Turn off)$/);
  await expect.poll(async () => (await tokens()).length).toBe(0);
  await shot('07-disabled');
  step('Reject a late invitation after opt out');
  send({ ...invitation, callId: 'fd919d05-5a2c-4e8e-b08e-46f9b594c353' });
  await delay(1000);
  await noCallMirror('opt out');
  console.log('PASS: two logins, zero implicit tokens, explicit ON, background notification, same call ID joined by both, hangup, explicit OFF. Synthetic FCM, no audio measurement.');
} catch (error) {
  console.error('Failed at:', stage, error.name);
  if (b && !b.isClosed()) {
    const info = await b.evaluate(() => [location.pathname.split('/')[1], document.querySelectorAll('button').length]).catch(() => null);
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
