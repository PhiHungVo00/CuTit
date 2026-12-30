import test from 'node:test';
import assert from 'node:assert/strict';
import * as identity from '../dist/index.js';
import { Capacitor, registerPlugin } from '@capacitor/core';
const { IdentityError, beginGoogleSignIn, configureGoogleIdentity, getGoogleIdToken, isGoogleSignInAvailable } = identity;

const define = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

/** Môi trường web giả: window.open, location, BroadcastChannel để test điều khiển tin nhắn */
function webEnv(t) {
  configureGoogleIdentity({ webClientId: 'abc.apps.googleusercontent.com' });
  const channels = [];
  class FakeChannel {
    constructor(name) {
      this.name = name;
      this.closed = false;
      this.onmessage = null;
      channels.push(this);
    }
    close() {
      this.closed = true;
    }
  }
  let popup = null;
  let allow = true;
  let openArgs;
  const open = t.mock.fn((...args) => {
    openArgs = args;
    if (!allow) return null;
    popup = { closed: false, location: { href: '' }, close() { this.closed = true; } };
    return popup;
  });
  define('window', { open });
  define('location', { origin: 'https://app.test' });
  define('BroadcastChannel', FakeChannel);
  t.after(() => {
    delete globalThis.window;
    delete globalThis.location;
    delete globalThis.BroadcastChannel;
  });
  return {
    open,
    channels,
    get popup() { return popup; },
    get openArgs() { return openArgs; },
    set allow(v) { allow = v; },
    lastChannel: () => channels.at(-1),
    // googlePopup nạp lười: chờ vài vòng setImmediate tới khi location.href có giá trị (có giới hạn)
    async waitHref() {
      for (let i = 0; i < 100 && !popup?.location.href; i++) await new Promise((r) => setImmediate(r));
      assert.ok(popup?.location.href, 'location.href phải được gán sau khi import lười');
    }
  };
}
const paramsOf = (popup) => new URL(popup.location.href).searchParams;

test('chưa cấu hình OAuth client: nút ẩn, lấy token ném not_configured (không sập)', async () => {
  configureGoogleIdentity({});
  assert.equal(isGoogleSignInAvailable(), false);
  await assert.rejects(getGoogleIdToken('n'.repeat(20)), (e) => e instanceof IdentityError && e.code === 'not_configured');
  configureGoogleIdentity({ webClientId: '   ' });
  assert.equal(isGoogleSignInAvailable(), false);
});

test('web: popup mở đồng bộ trong cú bấm, URL OAuth đủ tham số, chỉ nhận tin đúng state', async (t) => {
  const env = webEnv(t);
  // chưa gọi beginGoogleSignIn => failed
  await assert.rejects(getGoogleIdToken('nonce-chua'), (e) => e instanceof IdentityError && e.code === 'failed');
  const end = beginGoogleSignIn();
  assert.deepEqual(env.openArgs, ['', 'becutit-google', 'popup,width=480,height=640']);
  assert.equal(env.popup.location.href, '', 'chưa có URL/nonce cho tới khi gọi getGoogleIdToken');
  const pending = getGoogleIdToken('nonce-abc');
  await env.waitHref();
  const popup = env.popup;
  const channel = env.lastChannel();
  assert.equal(env.channels.length, 1);
  assert.equal(channel.name, 'becutit-google');
  const u = new URL(popup.location.href);
  assert.equal(`${u.origin}${u.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth');
  const p = u.searchParams;
  assert.equal(p.get('client_id'), 'abc.apps.googleusercontent.com');
  assert.equal(p.get('response_type'), 'id_token');
  assert.equal(p.get('scope'), 'openid email');
  assert.equal(p.get('nonce'), 'nonce-abc');
  assert.equal(p.get('prompt'), 'select_account');
  assert.equal(p.get('redirect_uri'), 'https://app.test/google-callback');
  assert.match(p.get('state'), /^[0-9a-f]{32}$/);
  // sai state: bỏ qua, chưa đóng gì
  channel.onmessage({ data: { state: '0'.repeat(32), idToken: 'token-sai' } });
  channel.onmessage({ data: { state: 'f'.repeat(32), error: 'access_denied' } });
  assert.equal(popup.closed, false);
  assert.equal(channel.closed, false);
  channel.onmessage({ data: { state: p.get('state'), idToken: 'token-dung' } });
  assert.equal(await pending, 'token-dung');
  assert.equal(popup.closed, true);
  assert.equal(channel.closed, true);
  end();
});

test('web: access_denied => cancelled; lỗi khác => failed; luôn dọn popup và channel', async (t) => {
  const env = webEnv(t);
  const run = async (msg, code) => {
    const end = beginGoogleSignIn();
    const pending = getGoogleIdToken('nonce-loi');
    await env.waitHref();
    const popup = env.popup;
    const channel = env.lastChannel();
    channel.onmessage({ data: { state: paramsOf(popup).get('state'), ...msg } });
    await assert.rejects(pending, (e) => e instanceof IdentityError && e.code === code);
    assert.equal(popup.closed, true);
    assert.equal(channel.closed, true);
    end();
  };
  await run({ error: 'access_denied' }, 'cancelled');
  await run({ error: 'server_error' }, 'failed');
  await run({}, 'failed');
});

test('web: đóng popup => cancelled sau 1 giây; token tới trong 1 giây vẫn nhận; chặn popup => popup_blocked; hàm dọn đóng popup', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const env = webEnv(t);

  // người dùng đóng popup
  const end1 = beginGoogleSignIn();
  const p1 = getGoogleIdToken('nonce-dong');
  await env.waitHref();
  const popup1 = env.popup;
  const ch1 = env.lastChannel();
  popup1.closed = true;
  t.mock.timers.tick(500); // phát hiện đóng, chờ thêm 1 giây
  t.mock.timers.tick(1000);
  await assert.rejects(p1, (e) => e instanceof IdentityError && e.code === 'cancelled');
  assert.equal(ch1.closed, true);
  end1();

  // token tới sau khi popup closed nhưng trong 1 giây => vẫn nhận
  const end2 = beginGoogleSignIn();
  const p2 = getGoogleIdToken('nonce-muon');
  await env.waitHref();
  const popup2 = env.popup;
  const ch2 = env.lastChannel();
  const state2 = paramsOf(popup2).get('state');
  popup2.closed = true;
  t.mock.timers.tick(500);
  t.mock.timers.tick(500);
  ch2.onmessage({ data: { state: state2, idToken: 'token-muon' } });
  assert.equal(await p2, 'token-muon');
  assert.equal(ch2.closed, true);
  t.mock.timers.tick(2000); // timeout đã dọn, không reject lần nữa
  end2();

  // trình duyệt chặn popup
  env.allow = false;
  const end3 = beginGoogleSignIn();
  await assert.rejects(getGoogleIdToken('nonce-chan'), (e) => e instanceof IdentityError && e.code === 'popup_blocked');
  end3();

  // hàm dọn đóng popup còn mở; sau đó chưa begin => failed
  env.allow = true;
  const end4 = beginGoogleSignIn();
  const popup4 = env.popup;
  assert.equal(popup4.closed, false);
  end4();
  assert.equal(popup4.closed, true);
  await assert.rejects(getGoogleIdToken('nonce-sau'), (e) => e instanceof IdentityError && e.code === 'failed');
});

test('native giữ luồng Credential Manager và phân biệt không có tài khoản với hủy', async (t) => {
  configureGoogleIdentity({ webClientId: 'abc.apps.googleusercontent.com' });
  t.mock.method(Capacitor, 'isNativePlatform', () => true);
  const open = t.mock.fn(() => null);
  define('window', { open });
  t.after(() => {
    delete globalThis.window;
  });
  const end = beginGoogleSignIn();
  assert.equal(open.mock.callCount(), 0);
  end();
  const login = t.mock.fn(async () => { throw new Error('Google Sign-In failed: No credentials available (dismiss)'); });
  registerPlugin('SocialLogin', { web: () => ({ initialize: async () => undefined, login }) });
  t.mock.method(console, 'warn', () => {});
  await assert.rejects(getGoogleIdToken('nonce'), { code: 'no_account' });
  assert.deepEqual(login.mock.calls[0].arguments, [{ provider: 'google', options: { nonce: 'nonce' } }]);
  login.mock.mockImplementation(async () => { throw new Error('dismiss'); });
  await assert.rejects(getGoogleIdToken('nonce'), { code: 'cancelled' });
});

test('native: KHÔNG truyền `scopes` cho SocialLogin.login (Capgo từ chối khi MainActivity chưa cấu hình; ID token đã có email/profile)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/identity.ts', import.meta.url), 'utf8');
  const call = src.slice(src.indexOf('SocialLogin.login('), src.indexOf('SocialLogin.login(') + 200);
  assert.ok(call.includes('nonce'), 'phải tìm thấy lời gọi login có nonce');
  assert.doesNotMatch(call, /scopes/);
});
