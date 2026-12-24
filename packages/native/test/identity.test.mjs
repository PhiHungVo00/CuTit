import test from 'node:test';
import assert from 'node:assert/strict';
import * as identity from '../dist/index.js';
import { Capacitor, registerPlugin } from '@capacitor/core';
const { IdentityError, configureGoogleIdentity, getGoogleIdToken, isGoogleSignInAvailable } = identity;

test('chưa cấu hình OAuth client: nút ẩn, lấy token ném not_configured (không sập)', async () => {
  configureGoogleIdentity({});
  assert.equal(isGoogleSignInAvailable(), false);
  await assert.rejects(getGoogleIdToken('n'.repeat(20)), (e) => e instanceof IdentityError && e.code === 'not_configured');
  configureGoogleIdentity({ webClientId: '   ' });
  assert.equal(isGoogleSignInAvailable(), false);
});

test('web vẽ nút Google và trả nonce trong token, kể cả popup mở trước khi làm mới', async (t) => {
  configureGoogleIdentity({ webClientId: 'abc.apps.googleusercontent.com' });
  assert.equal(isGoogleSignInAvailable(), true);
  assert.equal(identity.usesGoogleRenderedButton(), true);
  let cfg;
  let button;
  const results = [];
  globalThis.google = {
    accounts: {
      id: {
        initialize: (c) => (cfg = c),
        renderButton: (el, opts) => (button = { el, opts })
      }
    }
  };
  t.after(() => delete globalThis.google);
  const el = { replaceChildren() {} };
  const draw = (nonce, locale) => identity.renderGoogleButton(el, {
    nonce, locale, width: 420, onCredential: (r) => results.push(r)
  });
  await draw('nonce-cu', 'vi');
  await draw('nonce-moi', 'en');
  assert.equal(cfg.nonce, 'nonce-moi');
  assert.equal(cfg.client_id, 'abc.apps.googleusercontent.com');
  assert.equal(cfg.use_fedcm_for_button, undefined);
  assert.deepEqual(button, { el, opts: { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', logo_alignment: 'center', width: 400, locale: 'en' } });
  const token = (payload) => `e30.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2ln`;
  const idToken = token({ nonce: 'nonce-cu' });
  cfg.callback({ credential: idToken });
  cfg.callback({ credential: token({ sub: 'x' }) });
  cfg.callback({ credential: 'TOKEN-HONG' });
  assert.deepEqual(results[0], { idToken, nonce: 'nonce-cu' });
  assert.deepEqual(results.slice(1).map((r) => r.code), ['failed', 'failed']);
  await assert.rejects(getGoogleIdToken('nonce-moi'), (e) => e.code === 'failed' && /web/i.test(e.message));
});

test('web nạp script một lần theo locale, dọn thẻ lỗi hoặc quá hạn để thử lại', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => { delete globalThis.document; delete globalThis.google; });
  const scripts = [];
  globalThis.document = {
    createElement: () => ({ remove() { this.removed = true; } }),
    head: { appendChild: (s) => scripts.push(s) }
  };
  const draw = (locale) => identity.renderGoogleButton({ replaceChildren() {} }, {
    nonce: 'nonce', locale, width: 320, onCredential() {}
  });
  const waitScripts = async (n) => { for (let i = 0; i < 100 && scripts.length < n; i++) await new Promise((r) => setImmediate(r)); assert.equal(scripts.length, n); };
  const first = draw('vi');
  await waitScripts(1);
  assert.match(scripts[0].src, /\?hl=vi$/);
  scripts[0].onerror();
  await assert.rejects(first, { code: 'failed' });
  assert.equal(scripts[0].removed, true);
  const second = draw('en');
  await waitScripts(2);
  t.mock.timers.tick(10_000);
  await assert.rejects(second, { code: 'failed' });
  assert.equal(scripts[1].removed, true);
  const retry = draw('en');
  const redraw = draw('vi');
  await waitScripts(3);
  assert.match(scripts[2].src, /\?hl=en$/);
  globalThis.google = { accounts: { id: { initialize() {}, renderButton() {} } } };
  scripts[2].onload();
  await Promise.all([retry, redraw]);
  assert.equal(scripts.length, 3);
});

test('native giữ luồng Credential Manager và phân biệt không có tài khoản với hủy', async (t) => {
  t.mock.method(Capacitor, 'isNativePlatform', () => true);
  const login = t.mock.fn(async () => { throw new Error('Google Sign-In failed: No credentials available (dismiss)'); });
  registerPlugin('SocialLogin', { web: () => ({ initialize: async () => undefined, login }) });
  t.mock.method(console, 'warn', () => {});
  assert.equal(identity.usesGoogleRenderedButton(), false);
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
