// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { coarseAgent, isNoise } from './sentry';

const bodies: string[] = [];

beforeEach(() => {
  bodies.length = 0;
  vi.resetModules();
  vi.stubEnv('VITE_SENTRY_DSN', 'https://khoa@sentry.example/2');
  vi.stubEnv('VITE_APP_VERSION', '1.2.3');
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    bodies.push(typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body as Uint8Array));
    return new Response('{}');
  });
  history.replaceState(null, '', '/tin-nhan/rieng?ten=rieng');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('gửi lỗi đã lọc, không kèm trang đang mở, người dùng hay vết thao tác', async () => {
  const { send } = await import('./sentry');
  send(new TypeError('hỏng khi đọc "tin nhắn rieng" của lan@x.vn'), 'screen');
  await vi.waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).not.toMatch(/rieng|lan@|localhost:3000\/tin-nhan/);
  const event = JSON.parse(bodies[0].split('\n')[2]);
  expect(event.exception.values[0].type).toBe('TypeError');
  expect(event.exception.values[0].stacktrace.frames.length).toBeGreaterThan(0);
  expect(event.tags).toMatchObject({ source: 'web', channel: 'web', app_version: '1.2.3', where: 'screen' });
  expect(event.release).toBe('becutit-app@1.2.3');
  expect(event.sdk.settings.infer_ip).toBe('never');
  for (const k of ['user', 'request', 'breadcrumbs', 'extra', 'contexts']) expect(event[k]).toBeUndefined();
});

it('không gửi lại cùng một lỗi, tối đa 5 lỗi khác nhau mỗi lần mở app', async () => {
  const { send } = await import('./sentry');
  const same = new Error('giống nhau');
  send(same, 'window');
  send(same, 'window');
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) send(new Error(`lỗi ${name}`), 'window');
  await vi.waitFor(() => expect(bodies.length).toBeGreaterThanOrEqual(5));
  await new Promise((r) => setTimeout(r, 50));
  expect(bodies).toHaveLength(5);
});

it('bỏ qua mất mạng, hủy, từ chối quyền và lỗi rỗng', () => {
  for (const e of [null, undefined, new TypeError('Failed to fetch'), new DOMException('x', 'AbortError'), new DOMException('x', 'NotAllowedError'), new Error('Failed to fetch dynamically imported module: /a.js')]) expect(isNoise(e)).toBe(true);
  expect(isNoise(new TypeError('x is not a function'))).toBe(false);
});

it('chỉ giữ số phiên bản chính của máy', () => {
  expect(coarseAgent('Mozilla/5.0 (Linux; Android 14; 23127PN0CG Build/UKQ1) AppleWebKit/537.36 Chrome/131.0.6778.200 Mobile Safari/537.36')).toEqual({ os: 'Android 14', browser: 'Chrome 131' });
  expect(coarseAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Version/18.2 Mobile/15E148 Safari/604.1')).toEqual({ os: 'iOS 18', browser: 'Safari 18' });
});
