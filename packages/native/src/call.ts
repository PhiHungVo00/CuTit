import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Cầu nối native cho cuộc gọi bạn bè/nhóm (Dự án 4, Task 16). Android: plugin nội bộ `CallBridge` (call/CallPlugin.java):
 * dịch vụ nền giữ micro/camera khi app ra nền, đổi loa trong/ngoài/tai nghe, nút "Kết thúc" trên thông báo, xin quyền.
 * Web/PWA/iOS: không làm gì, không ném lỗi, không đụng plugin. Subpath `@vietlearning/native/call` (không vào gói đầu).
 */
export type CallAudioRoute = 'earpiece' | 'speaker' | 'wired' | 'bluetooth';
export type CallPermissionState = 'granted' | 'denied' | 'unsupported';
export interface CallPermissions {
  mic: CallPermissionState;
  camera: CallPermissionState;
  bluetooth: CallPermissionState;
}
/** Người dùng bấm nút trên thông báo cuộc gọi đến (Java `IncomingCallNotification`) */
export interface CallAction {
  action: 'answer' | 'decline';
  callId: string;
  /** Chỉ dùng tại cầu nối để đối chiếu lần đồng ý cục bộ, không chuyển lên URL hay API cuộc gọi. */
  consentId: string;
  conversationId?: string;
  video: boolean;
  /** app đang hiển thị lúc bấm nút */
  inApp: boolean;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CallServiceOptions {
  title: string;
  peerName: string;
  video: boolean;
  /** Chữ của nút trên thông báo (theo ngôn ngữ app) */
  hangupLabel: string;
}

type Listener = { remove(): Promise<void> | void };
export interface CallPluginLike {
  start(o: CallServiceOptions): Promise<unknown>;
  stop(): Promise<unknown>;
  setSpeaker(o: { on: boolean }): Promise<unknown>;
  requestCallPermissions(o: { video: boolean }): Promise<CallPermissions>;
  addListener(event: string, cb: (payload: never) => void): Promise<Listener>;
}

export interface CallDeps {
  /** Plugin BỌC trong object và trả đồng bộ: proxy plugin Capacitor không được đi qua Promise (bị dò `.then` và treo). */
  plugin: () => { plugin: CallPluginLike };
  supported: () => boolean;
}

export interface CallBridge {
  startCallService(o: CallServiceOptions): Promise<void>;
  stopCallService(): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  onAudioRouteChanged(cb: (route: CallAudioRoute) => void): () => void;
  /** Người dùng bấm "Kết thúc" trên thông báo dịch vụ nền */
  onHangup(cb: () => void): () => void;
  requestCallPermissions(o: { video: boolean }): Promise<CallPermissions>;
  /** Nút Trả lời/Từ chối trên thông báo cuộc gọi đến; sự kiện đến trước khi nghe (mở app nguội) được giữ lại */
  onCallAction(cb: (a: CallAction) => void): () => void;
}

const ROUTES: readonly string[] = ['earpiece', 'speaker', 'wired', 'bluetooth'];
const UNSUPPORTED: CallPermissions = { mic: 'unsupported', camera: 'unsupported', bluetooth: 'unsupported' };

export function createCallBridge(deps: CallDeps): CallBridge {
  let running = false;
  // Xếp hàng start/stop để không bao giờ chạy đảo thứ tự
  let chain: Promise<unknown> = Promise.resolve();
  const queue = (fn: () => Promise<unknown>): Promise<void> => {
    const next = chain.then(fn).then(
      () => undefined,
      () => undefined // dịch vụ nền bị từ chối: cuộc gọi vẫn chạy ở nền trước
    );
    chain = next;
    return next;
  };

  const listen = (event: string, cb: (payload: never) => void): (() => void) => {
    if (!deps.supported()) return () => undefined;
    let off = false;
    const handle = deps
      .plugin()
      .plugin.addListener(event, ((p: never) => {
        if (!off) cb(p);
      }) as (payload: never) => void)
      .then(
        (h) => ({ h }),
        () => undefined
      );
    return () => {
      off = true;
      void handle.then((r) => r?.h.remove());
    };
  };

  return {
    startCallService(o) {
      if (!deps.supported() || running) return Promise.resolve();
      running = true;
      return queue(() => deps.plugin().plugin.start(o));
    },
    stopCallService() {
      if (!deps.supported() || !running) return Promise.resolve();
      running = false;
      return queue(() => deps.plugin().plugin.stop());
    },
    setSpeaker(on) {
      if (!deps.supported()) return Promise.resolve();
      return queue(() => deps.plugin().plugin.setSpeaker({ on }));
    },
    onAudioRouteChanged(cb) {
      return listen('routeChanged', ((e: { route?: unknown }) => {
        if (typeof e?.route === 'string' && ROUTES.includes(e.route)) cb(e.route as CallAudioRoute);
      }) as (payload: never) => void);
    },
    onHangup(cb) {
      return listen('hangup', (() => cb()) as (payload: never) => void);
    },
    onCallAction(cb) {
      return listen('callAction', ((e: { action?: unknown; callId?: unknown; consentId?: unknown; conversationId?: unknown; video?: unknown; inApp?: unknown }) => {
        if ((e?.action === 'answer' || e?.action === 'decline') && typeof e.callId === 'string' && UUID.test(e.callId)
            && typeof e.consentId === 'string' && UUID.test(e.consentId)) {
          const cid = e.action === 'answer' && typeof e.conversationId === 'string' && UUID.test(e.conversationId) ? e.conversationId : undefined;
          cb({ action: e.action, callId: e.callId, consentId: e.consentId, video: e.video === true, inApp: e.inApp === true, ...(cid ? { conversationId: cid } : {}) });
        }
      }) as (payload: never) => void);
    },
    async requestCallPermissions(o) {
      if (!deps.supported()) return UNSUPPORTED;
      try {
        return await deps.plugin().plugin.requestCallPermissions(o);
      } catch {
        return UNSUPPORTED;
      }
    }
  };
}

let registered: CallPluginLike | undefined;
const defaultBridge = createCallBridge({
  supported: () => Capacitor.getPlatform() === 'android',
  plugin: () => ({ plugin: (registered ??= registerPlugin<CallPluginLike>('CallBridge')) })
});

export const startCallService = (o: CallServiceOptions): Promise<void> => defaultBridge.startCallService(o);
export const stopCallService = (): Promise<void> => defaultBridge.stopCallService();
export const setSpeaker = (on: boolean): Promise<void> => defaultBridge.setSpeaker(on);
export const onAudioRouteChanged = (cb: (route: CallAudioRoute) => void): (() => void) => defaultBridge.onAudioRouteChanged(cb);
export const onHangup = (cb: () => void): (() => void) => defaultBridge.onHangup(cb);
export const requestCallPermissions = (o: { video: boolean }): Promise<CallPermissions> => defaultBridge.requestCallPermissions(o);
export const onCallAction = (cb: (a: CallAction) => void): (() => void) => defaultBridge.onCallAction(cb);
