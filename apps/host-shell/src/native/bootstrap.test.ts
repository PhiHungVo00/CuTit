// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  addListener: vi.fn(), exitApp: vi.fn(), hide: vi.fn(), register: vi.fn(), setTheme: vi.fn()
}));
vi.mock('@capacitor/core', () => ({ registerPlugin: native.register }));
vi.mock('@capacitor/app', () => ({ App: native }));
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: native.hide } }));
afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.className = '';
  history.replaceState({}, '', '/');
});

it('web không nạp cầu nối, không gắn phím Back hay đổi màu thanh hệ thống', async () => {
  const { applySystemBars, bootstrapNative } = await import('./bootstrap');
  applySystemBars('light');
  await bootstrapNative(vi.fn());
  expect(native.register).not.toHaveBeenCalled();
  expect(native.addListener).not.toHaveBeenCalled();
  expect(native.hide).not.toHaveBeenCalled();
});

it('Android: dùng một cầu nối, đổi màu đúng thứ tự, Back có thể bị chặn và ẩn splash', async () => {
  vi.stubGlobal('androidBridge', {});
  native.register.mockReturnValue({ setTheme: native.setTheme });
  const { applySystemBars, bootstrapNative } = await import('./bootstrap');
  applySystemBars('dark');
  applySystemBars('light');
  const navigate = vi.fn();
  await bootstrapNative(navigate);
  expect(native.register).toHaveBeenCalledTimes(1);
  expect(native.register).toHaveBeenCalledWith('SystemBars');
  expect(native.setTheme.mock.calls).toEqual([[{dark: true, color: '#1F1710'}], [{dark: false, color: '#FBF3E4'}]]);
  expect(document.documentElement.classList.contains('platform-android')).toBe(true);
  expect(native.hide).toHaveBeenCalledWith({ fadeOutDuration: 150 });
  expect(native.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
  const [,back] = native.addListener.mock.calls[0];
  history.replaceState({}, '', '/ho-so');
  window.addEventListener('app:back', (event) => event.preventDefault(), { once: true });
  back({ canGoBack: true });
  expect(navigate).not.toHaveBeenCalled();
  expect(native.exitApp).not.toHaveBeenCalled();
  back({ canGoBack: true });
  expect(navigate).toHaveBeenCalledTimes(1);
  history.replaceState({}, '', '/');
  back({ canGoBack: true });
  expect(native.exitApp).toHaveBeenCalledTimes(1);
});
