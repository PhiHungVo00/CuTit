import { clearCallHint } from './callHint';
import { onCallAction } from '@vietlearning/native/call';
import { getPushToken, onPushOpen, onPushReceived, onPushToken, pushPermission, registerPush, unregisterPush } from '@vietlearning/native/push';
import { learnerStore } from '@vietlearning/state';
import { mountPushPrompt, showPushBanner } from '../screens/chung/PushPrompt';
import { bannerTarget, createCallActionHandler, createDeclineCall, createPushSync, deepLinkPath } from './pushSync';

/**
 * Nối thật (chunk LƯỜI, chỉ app native nạp — App.tsx): cầu nối push ↔ Gateway ↔ điều hướng ↔ phiên tài khoản.
 * Bản web không bao giờ nạp tệp này. Phần logic đã test ở pushSync.ts; ở đây chỉ lắp phụ thuộc thật.
 */
let navigateFn: (path: string) => void = (p) => window.dispatchEvent(new CustomEvent('becutit:navigate', { detail: p }));

const sync = createPushSync({
  push: { registerPush, onPushToken, onPushOpen, unregisterPush, getPushToken, pushPermission },
  rest: async () => (await import('@vietlearning/api-client/social')).createSocialRest(),
  appBuild: () => Number(import.meta.env.VITE_APP_BUILD) || 0,
  locale: () => learnerStore.getState().preferences.uiLanguage,
  navigate: (p) => navigateFn(p)
});

/** Bộ đồng bộ push dùng chung (màn Tin nhắn gọi `enable()` đúng lúc, sau lời giải thích). */
export const getPushSync = () => sync;

/**
 * Lời xin quyền thông báo hiện dưới dạng thẻ nổi trên danh sách Tin nhắn, gắn từ ĐÂY (chunk native) chứ không từ
 * SocialRoute: chunk chat đã sát trần size-limit và bản web không được tốn thêm byte nào. Dò đường dẫn bằng
 * popstate + pushState/replaceState (BrowserRouter dùng đúng các hàm này).
 */
let onEligibleReset: () => void = () => undefined;

function mountPromptOnChatList(): void {
  let unmount: (() => void) | undefined;
  // Chỉ người ĐỦ điều kiện chat (Gate của mfe-social phát `becutit:chat-eligible`) mới thấy lời xin quyền: người dưới 18,
  // khách, chưa khai tuổi/handle không thấy. Quên khi đổi/kết thúc phiên (tài khoản khác phải qua cổng lại).
  let eligible = false;
  const onList = () => window.location.pathname.replace(/\/+$/, '') === '/tin-nhan';
  const show = () => {
    if (onList() && eligible && !unmount) unmount = mountPushPrompt();
    else if (!(onList() && eligible) && unmount) {
      unmount();
      unmount = undefined;
    }
  };
  if ((window.history as unknown as { __becutitPatched?: boolean }).__becutitPatched) return; // idempotent
  (window.history as unknown as { __becutitPatched?: boolean }).__becutitPatched = true;
  for (const k of ['pushState', 'replaceState'] as const) {
    const orig = window.history[k].bind(window.history);
    window.history[k] = (...a: Parameters<History['pushState']>) => {
      orig(...a);
      show();
    };
  }
  window.addEventListener('popstate', () => show());
  window.addEventListener('becutit:chat-eligible', () => {
    eligible = true;
    show();
    void sync.onEligible();
  });
  onEligibleReset = () => {
    eligible = false;
    show();
  };
  show();
}

let started = false;

/** Gọi MỘT lần khi mở app native: nghe chạm thông báo + deep link (kể cả mở app nguội) và gắn đăng xuất/xóa tài khoản. */
export async function startPushWiring(navigate: (path: string) => void, auth: { info(): Promise<{ kind: 'guest' | 'account'; userId: string } | null>; onBeforeEnd(cb: () => Promise<void>): unknown; onUserChange(cb: (e: { reason: string }) => void): unknown }): Promise<void> {
  if (started) return;
  started = true;
  navigateFn = navigate;
  sync.listenOpen();
  // Nút Trả lời/Từ chối trên thông báo cuộc gọi đến (kể cả mở app nguội: native giữ sự kiện tới khi có người nghe)
  auth.onBeforeEnd(async () => clearCallHint());
  auth.onUserChange(clearCallHint);
  const callAction = createCallActionHandler({
    navigate,
    owner: async () => {
      const info = await auth.info();
      return info?.kind === 'account' ? info.userId : null;
    },
    declineCall: createDeclineCall(auth, async (id) => (await import('@vietlearning/api-client/social')).createSocialRest().declineCall(id)),
    minimize: async () => (await import('@capacitor/app')).App.minimizeApp()
  });
  onCallAction((a) => void callAction(a));
  // Thông báo đến lúc app ở nền trước: Android không tự hiện ⇒ biểu ngữ trong app (spec 9), bấm để mở đích
  onPushReceived((n) => {
    const to = bannerTarget(n, window.location.pathname);
    if (to && (n.title || n.body)) showPushBanner(n.title ?? '', n.body ?? '', () => navigate(to));
  });
  mountPromptOnChatList();

  const { App } = await import('@capacitor/app');
  const go = (url: string | undefined) => {
    const p = url ? deepLinkPath(url) : null;
    if (p) navigate(p);
  };
  void App.addListener('appUrlOpen', (e) => go(e.url));
  // Mở app nguội bằng deep link: sự kiện appUrlOpen có thể đã qua trước khi nghe
  void App.getLaunchUrl().then((r) => go(r?.url), () => undefined);

  // Đăng xuất / xóa tài khoản: xóa token thiết bị ở server trước khi phiên bị thu hồi
  auth.onBeforeEnd(() => sync.disable());
  // Đổi người dùng trong CÙNG phiên app: người mới nhận push; phiên bị kết thúc từ xa thì hủy token ở FCM
  auth.onUserChange((e) => {
    if (e.reason !== 'password-changed') onEligibleReset(); // cùng người: điều kiện chat không đổi
    void sync.onUserChange(e.reason);
  });

  // Quyền đã cấp từ trước (không hiện hộp thoại): nối plugin ngay để KHÔNG lỡ thông báo mở app nguội và làm mới token.
  // Chưa cấp ⇒ chờ màn Tin nhắn xin đúng lúc.
  if ((await pushPermission()) === 'granted') void sync.enable();
}
