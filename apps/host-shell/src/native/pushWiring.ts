import { clearCallHint } from './callHint';
import { onCallAction } from '@vietlearning/native/call';
import { announcementConsent, getPushToken, onPushOpen, onPushReceived, onPushToken, pushConsent, pushPermission, registerPush, unregisterPush } from '@vietlearning/native/push';
import { createPushConsent } from './pushConsent';
import { SOCIAL_ENTRY_ENABLED } from '../social/flag';
import { learnerStore } from '@vietlearning/state';
import { getAnnouncementPref, revokeAnnouncementConsent, setAnnouncementOptIn } from './announcementRest';
import { mountPushPrompt, showPushBanner } from '../screens/chung/PushPrompt';
import { mountAnnouncementPrompt } from '../screens/chung/AnnouncementPrompt';
import { bannerTarget, createAnnouncementSync, createCallActionHandler, createDeclineCall, createPushSync, deepLinkPath, pushOpenPath } from './pushSync';

/**
 * Nối thật (chunk LƯỜI, chỉ app native nạp — App.tsx): cầu nối push ↔ Gateway ↔ điều hướng ↔ phiên tài khoản.
 * Bản web không bao giờ nạp tệp này. Phần logic đã test ở pushSync.ts; ở đây chỉ lắp phụ thuộc thật.
 */
let navigateFn: (path: string) => void = (p) => window.dispatchEvent(new CustomEvent('becutit:navigate', { detail: p }));

let getOwner: () => Promise<string | null> = async () => null;
const rest = async () => (await import('@vietlearning/api-client/social')).createSocialRest();
const sync = createPushSync({
  push: { registerPush, onPushToken, onPushOpen, unregisterPush, getPushToken, pushPermission },
  rest: async () => {
    const api = await rest();
    return {
      registerPushToken: api.registerPushToken,
      revokePushConsent: async (id) => {
        const owner = await getOwner();
        if (!owner) return;
        await api.revokePushConsent(id);
        if (owner === await getOwner() && !sync.registering(id)) await pushConsent.confirm(owner, id);
      }
    };
  },
  canSend: (id): Promise<boolean> => controller.canSend(id),
  canUnregister: (): boolean => !announcementController.active(),
  onRegistered: (id): void => controller.registered(id),
  appBuild: () => Number(import.meta.env.VITE_APP_BUILD) || 0,
  locale: () => learnerStore.getState().preferences.uiLanguage,
  navigate: (p): void => { if (SOCIAL_ENTRY_ENABLED && controller.active()) navigateFn(p); }
});

/** Bộ đồng bộ push dùng chung (màn Tin nhắn gọi `enable()` đúng lúc, sau lời giải thích). */
const controller = createPushConsent({
  enabled: SOCIAL_ENTRY_ENABLED,
  owner: () => getOwner(),
  native: pushConsent,
  permission: pushPermission,
  capability: async () => (await rest()).checkPushCapability(),
  revoke: async (id) => (await rest()).revokePushConsent(id),
  transport: sync
});

const announcementSync = createAnnouncementSync({
  push: { registerPush, onPushToken, pushPermission, unregisterPush },
  rest: async () => ({
    setAnnouncementOptIn,
    revokeAnnouncementConsent: async (id) => {
      const owner = await getOwner();
      if (!owner) return;
      await revokeAnnouncementConsent(id);
      if (owner === await getOwner() && !announcementSync.registering(id)) await announcementConsent.confirm(owner, id);
    }
  }),
  canSend: (id): Promise<boolean> => announcementController.canSend(id),
  canUnregister: (): boolean => !controller.active(),
  onRegistered: (id): void => announcementController.registered(id),
  appBuild: () => Number(import.meta.env.VITE_APP_BUILD) || 0,
  locale: () => learnerStore.getState().preferences.uiLanguage
});

const announcementController = createPushConsent({
  enabled: true,
  owner: () => getOwner(),
  native: announcementConsent,
  permission: pushPermission,
  capability: async () => {
    const pref = await getAnnouncementPref();
    if (!pref.available) throw Object.assign(new Error('unavailable'), { code: 'provider_unavailable', status: 503 });
  },
  revoke: (id) => revokeAnnouncementConsent(id),
  transport: announcementSync
});

// Vị trí trong luồng cuộn, không đè lên tin nhắn. Slot chỉ tồn tại sau cổng điều kiện chat.
// Trang riêng tư chỉ hiện nút Tắt nếu có bật trước đó, kể cả khi server không truy cập được.
function mountPromptOnChatList(): void {
  let host: HTMLElement | null = null;
  let unmount: (() => void) | undefined;
  let annHost: HTMLElement | null = null;
  let unmountAnn: (() => void) | undefined;
  const show = () => {
    if (SOCIAL_ENTRY_ENABLED) {
      const next = document.querySelector<HTMLElement>('[data-chat-push]');
      if (next === host) {
        if (host) host.hidden = !host.firstElementChild;
      } else {
        unmount?.();
        host = next;
        unmount = host ? mountPushPrompt(host, controller) : undefined;
      }
    }
    const nextAnn = document.querySelector<HTMLElement>('[data-announcement-push]');
    if (nextAnn === annHost) {
      if (annHost) annHost.hidden = !annHost.firstElementChild;
    } else {
      unmountAnn?.();
      annHost = nextAnn;
      unmountAnn = annHost ? mountAnnouncementPrompt(annHost, announcementController) : undefined;
    }
  };
  new MutationObserver(show).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('becutit:chat-eligible', () => void controller.refresh());
  show();
}

let started = false;

/** Gọi MỘT lần khi mở app native: nghe chạm thông báo + deep link (kể cả mở app nguội) và gắn đăng xuất/xóa tài khoản. */
export async function startPushWiring(navigate: (path: string) => void, auth: { info(): Promise<{ kind: 'guest' | 'account'; userId: string } | null>; onBeforeEnd(cb: () => Promise<void>): unknown; onUserChange(cb: (e: { reason: string }) => void): unknown }): Promise<void> {
  if (started) return;
  started = true;
  navigateFn = navigate;
  getOwner = async () => {
    const info = await auth.info();
    return info?.kind === 'account' ? info.userId : null;
  };
  auth.onBeforeEnd(async () => {
    await Promise.all([controller.disable(), announcementController.disable()]);
  });
  auth.onUserChange((e) => {
    void controller.onUserChange(e.reason);
    void announcementController.onUserChange(e.reason);
  });
  const ready = controller.refresh();
  // Mở app nguội từ thông báo: đợi lần đối chiếu đầu xong mới biết còn đồng ý hay không
  const announcementReady = announcementController.refresh();
  const openAnnouncement = (p: string) => void announcementReady.then(() => {
    if (announcementController.active()) navigate(p);
  });
  if (SOCIAL_ENTRY_ENABLED) sync.listenOpen();
  onPushOpen((o) => {
    if (o.type !== 'announcement') return;
    const p = pushOpenPath(o);
    if (!p || (p === '/ban-be' && !SOCIAL_ENTRY_ENABLED)) return;
    openAnnouncement(p);
  });
  // Nút Trả lời/Từ chối trên thông báo cuộc gọi đến (kể cả mở app nguội: native giữ sự kiện tới khi có người nghe)
  auth.onBeforeEnd(async () => clearCallHint());
  auth.onUserChange(clearCallHint);
  if (SOCIAL_ENTRY_ENABLED) onCallAction((a) => {
    // Cả lúc mở nguội và sau khi nạp mô-đun: phải còn đúng lần đồng ý khi tạo nút.
    void ready.then(async () => {
      const original = controller.callGrant(a.consentId);
      if (!original || !await original.valid() || original.signal.aborted) return;
      const [{ App }, api] = await Promise.all([import('@capacitor/app'), rest()]);
      await createCallActionHandler({
        grant: id => id === a.consentId && !original.signal.aborted ? original : undefined,
        navigate,
        declineCall: createDeclineCall(auth, api.declineCall),
        minimize: () => App.minimizeApp()
      })(a);
    }).catch(() => undefined);
  });
  // Thông báo đến lúc app ở nền trước: Android không tự hiện ⇒ biểu ngữ trong app (spec 9), bấm để mở đích
  onPushReceived((n) => {
    const allowed = n.type === 'announcement' ? announcementController.active() : (SOCIAL_ENTRY_ENABLED && controller.active());
    if (!allowed) return;
    const to = bannerTarget(n, window.location.pathname);
    if (to && (n.title || n.body)) showPushBanner(n.title ?? '', n.body ?? '', () => navigate(to));
  });
  mountPromptOnChatList();

  const { App } = await import('@capacitor/app');
  const go = (url: string | undefined) => {
    const p = url ? deepLinkPath(url) : null;
    if (!p) return;
    const isAppAnnouncement = /^becutit:\/\/app(\/|$)/i.test(url ?? '');
    if (isAppAnnouncement) {
      if (p === '/ban-be' && !SOCIAL_ENTRY_ENABLED) return;
      openAnnouncement(p);
    } else if (SOCIAL_ENTRY_ENABLED || p.startsWith('/moi/')) {
      navigate(p);
    }
  };
  void App.addListener('appUrlOpen', (e) => go(e.url));
  // Mở app nguội bằng deep link: sự kiện appUrlOpen có thể đã qua trước khi nghe
  void App.getLaunchUrl().then((r) => go(r?.url), () => undefined);

  const activity = (active: boolean) => {
    document.documentElement.toggleAttribute('data-app-background', !active);
    document.dispatchEvent(new Event('becutit:app-visibility'));
  };
  let observed = false;
  await App.addListener('appStateChange', ({ isActive }) => {
    observed = true;
    activity(isActive);
    if (isActive) {
      void controller.refresh();
      void announcementController.refresh();
    }
  });
  // Kết quả đọc ban đầu có thể về sau sự kiện Home/Quay lại; không ghi đè trạng thái mới.
  void App.getState().then(({ isActive }) => { if (!observed) activity(isActive); }, () => undefined);
  window.addEventListener('online', () => {
    void controller.refresh();
    void announcementController.refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void controller.refresh();
      void announcementController.refresh();
    }
  });
}
