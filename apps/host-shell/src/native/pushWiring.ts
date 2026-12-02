import { getPushToken, onPushOpen, onPushToken, pushPermission, registerPush, unregisterPush } from '@vietlearning/native';
import { learnerStore } from '@vietlearning/state';
import { createPushSync, deepLinkPath } from './pushSync';

/**
 * Nối thật (chunk LƯỜI, chỉ app native nạp — App.tsx): cầu nối push ↔ Gateway ↔ điều hướng ↔ phiên tài khoản.
 * Bản web không bao giờ nạp tệp này. Phần logic đã test ở pushSync.ts; ở đây chỉ lắp phụ thuộc thật.
 */
let navigateFn: (path: string) => void = (p) => window.dispatchEvent(new CustomEvent('becutit:navigate', { detail: p }));

const sync = createPushSync({
  push: { registerPush, onPushToken, onPushOpen, unregisterPush, getPushToken },
  rest: async () => (await import('@vietlearning/api-client/social')).createSocialRest(),
  appBuild: () => Number(import.meta.env.VITE_APP_BUILD) || 0,
  locale: () => learnerStore.getState().preferences.uiLanguage,
  navigate: (p) => navigateFn(p)
});

/** Bộ đồng bộ push dùng chung (màn Tin nhắn gọi `enable()` đúng lúc, sau lời giải thích). */
export const getPushSync = () => sync;

let started = false;

/** Gọi MỘT lần khi mở app native: nghe chạm thông báo + deep link (kể cả mở app nguội) và gắn đăng xuất/xóa tài khoản. */
export async function startPushWiring(navigate: (path: string) => void): Promise<void> {
  if (started) return;
  started = true;
  navigateFn = navigate;
  sync.listenOpen();

  const { App } = await import('@capacitor/app');
  const go = (url: string | undefined) => {
    const p = url ? deepLinkPath(url) : null;
    if (p) navigate(p);
  };
  void App.addListener('appUrlOpen', (e) => go(e.url));
  // Mở app nguội bằng deep link: sự kiện appUrlOpen có thể đã qua trước khi nghe
  void App.getLaunchUrl().then((r) => go(r?.url), () => undefined);

  // Quyền đã cấp từ trước (không hiện hộp thoại): nối plugin ngay để KHÔNG lỡ thông báo mở app nguội và làm mới token.
  // Chưa cấp ⇒ chờ màn Tin nhắn xin đúng lúc.
  if ((await pushPermission()) === 'granted') void sync.enable();

  // Đăng xuất / xóa tài khoản: xóa token thiết bị ở server trước khi phiên bị thu hồi
  const { session } = await import('../account/bootstrap');
  session().onBeforeEnd(() => sync.disable());
}
