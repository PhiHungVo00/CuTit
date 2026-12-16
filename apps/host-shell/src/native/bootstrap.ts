import { getPlatform, isNativeApp } from './platform';

/**
 * Khởi tạo các hành vi native khi chạy trong app Capacitor.
 * Plugin và cả `@capacitor/core` đều import động (R10) => bản web/PWA không tải mã Capacitor ở gói đầu.
 */
export { isNativeApp };

// Chỉ tải cầu nối khi thật sự chạy Capacitor. Cùng một promise giữ đúng thứ tự đổi giao diện.
let ready: Promise<typeof import('./integrations')> | undefined;
const load = () => (ready ??= import('./integrations'));

/** Gọi khi giao diện đổi. */
export function applySystemBars(theme: 'dark' | 'light'): void {
  if (!isNativeApp || getPlatform() !== 'android') return;
  load()
    .then(({ setTheme }) => setTheme(theme))
    .catch((err) => console.warn('[Native] Không đổi được màu thanh hệ thống', err));
}

export async function bootstrapNative(navigateBack: () => void): Promise<void> {
  if (!isNativeApp) return;

  document.documentElement.classList.add('native-app', `platform-${getPlatform()}`);

  await (await load()).attachNative(navigateBack);
}
