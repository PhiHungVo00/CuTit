import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Thông báo đẩy (FCM) cho app Android — dự án 4, Task 11. Plugin chính thức `@capacitor/push-notifications` (MIT).
 *
 * - Chỉ app Android có push. Web/PWA/iOS: `registerPush()` trả 'unsupported', KHÔNG lỗi, KHÔNG nạp plugin.
 * - Cầu nối này KHÔNG biết Gateway: token được trao qua `onPushToken`; việc POST/DELETE `/v1/chat/push-tokens`
 *   do Host làm (apps/host-shell/src/native/push.ts) để packages/native không phụ thuộc api-client.
 * - Thiếu Firebase (không có google-services.json, máy không có Play Services) ⇒ đăng ký hỏng THẦM LẶNG, app vẫn chạy.
 * - Dữ liệu từ thông báo là dữ liệu NGOÀI: chỉ nhận `type` đã biết và id đúng dạng UUID (`parsePushOpen`).
 * - Quyền POST_NOTIFICATIONS (Android 13+) chỉ được xin khi Host gọi `registerPush()` — Host gọi đúng lúc, kèm lời giải thích.
 */

export type PushPermission = 'granted' | 'denied' | 'unsupported';
export type PushType = 'msg' | 'call' | 'friend' | 'feedback' | 'announcement';
export interface PushOpen {
  type: PushType;
  cid?: string;
  callId?: string;
  callKind?: 'voice' | 'video';
  broadcastId?: string;
  path?: string;
}
export interface PushReceived extends PushOpen {
  title?: string;
  body?: string;
}

/** Kênh thông báo Android — Java `NotificationChannels` tạo đúng các id này, Gateway gửi `channel_id` cùng tên. */
export const PUSH_CHANNELS = { messages: 'messages', calls: 'calls', friends: 'friends', announcements: 'announcements' } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPES: readonly string[] = ['msg', 'call', 'friend', 'feedback', 'announcement'];
export const ANNOUNCEMENT_PATHS: readonly string[] = [
  '/',
  '/luyen-tap-chung',
  '/hoi-thoai',
  '/ban-be',
  '/ho-so',
  '/cai-dat/quyen-rieng-tu',
  '/gop-y'
];

/** Gói `data` của thông báo ⇒ đích mở app; sai dạng ⇒ null (không điều hướng). */
export function parsePushOpen(data: unknown): PushOpen | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const type = d.type;
  if (typeof type !== 'string' || !TYPES.includes(type)) return null;
  const cid = typeof d.cid === 'string' && UUID.test(d.cid) ? d.cid : undefined;
  const callId = typeof d.callId === 'string' && UUID.test(d.callId) ? d.callId : undefined;
  if (type === 'msg') return cid ? { type, cid } : null;
  const callKind = d.callKind === 'voice' || d.callKind === 'video' ? d.callKind : undefined;
  if (type === 'call') return callId ? { type, callId, ...(callKind ? { callKind } : {}) } : null;
  if (type === 'announcement') {
    const broadcastId = typeof d.broadcastId === 'string' && UUID.test(d.broadcastId) ? d.broadcastId : undefined;
    const path = typeof d.path === 'string' && ANNOUNCEMENT_PATHS.includes(d.path) ? d.path : undefined;
    return broadcastId && path ? { type, broadcastId, path } : null;
  }
  return { type: type as PushType };
}

/** Phần của plugin mà cầu nối dùng (để test thay bằng bản giả). */
export interface PushPluginLike {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  unregister(): Promise<void>;
  addListener(event: string, cb: (payload: never) => void): Promise<{ remove(): Promise<void> | void }>;
}

export interface PushBridge {
  /** Trạng thái quyền, KHÔNG hiện hộp thoại: 'prompt' = chưa hỏi lần nào (lúc nên giải thích trước khi xin). */
  pushPermission(): Promise<PushPermission | 'prompt'>;
  /** Xin quyền (nếu chưa hỏi) rồi đăng ký token. Không bao giờ ném. */
  registerPush(prompt?: boolean): Promise<PushPermission>;
  /** Nghe token (kể cả khi đổi). Người nghe đến muộn nhận ngay token hiện có. Trả hàm hủy. */
  onPushToken(cb: (token: string) => void): () => void;
  /** Người dùng chạm thông báo (kể cả mở app nguội). Dữ liệu sai dạng bị bỏ. */
  onPushOpen(cb: (open: PushOpen) => void): () => void;
  /** Thông báo đến lúc app ở nền trước (Android không tự hiện): để app vẽ biểu ngữ trong app. */
  onPushReceived(cb: (n: PushReceived) => void): () => void;
  getPushToken(): string | undefined;
  /** Hủy đăng ký ở FCM, gỡ listener, quên token. Trả token cũ để Host xóa ở server. Không bao giờ ném. */
  unregisterPush(): Promise<string | undefined>;
}

export interface PushDeps {
  /** Trả plugin BỌC trong object: proxy plugin Capacitor trả thẳng qua Promise sẽ bị dò `.then` và treo mãi. */
  plugin: () => Promise<{ plugin: PushPluginLike }>;
  supported: () => boolean;
  /**
   * Firebase đã khởi tạo chưa (có google-services.json lúc build)? Thiếu ⇒ KHÔNG gọi `register()`: plugin push ném
   * IllegalStateException ở luồng nền và SẬP app (đã gặp trên AVD). Mặc định: coi như đã cấu hình (test/web).
   */
  configured?: () => Promise<boolean>;
}

export function createPush(deps: PushDeps): PushBridge {
  let token: string | undefined;
  let plugin: PushPluginLike | undefined;
  let handles: Array<{ remove(): Promise<void> | void }> = [];
  let listening: Promise<void> | undefined;
  const tokenCbs = new Set<(t: string) => void>();
  const openCbs = new Set<(o: PushOpen) => void>();
  const recvCbs = new Set<(n: PushReceived) => void>();

  const fan = <T>(set: Set<(v: T) => void>, v: T): void => {
    for (const cb of [...set]) {
      try {
        cb(v);
      } catch {
        /* một người nghe lỗi không được chặn người khác */
      }
    }
  };

  // Trả object bọc: proxy plugin Capacitor không được đi qua Promise (bị dò `.then` và treo)
  const load = async (): Promise<{ p: PushPluginLike }> => ({ p: (plugin ??= (await deps.plugin()).plugin) });

  async function listen(p: PushPluginLike): Promise<void> {
    const add = async (event: string, cb: (payload: never) => void) => void handles.push(await p.addListener(event, cb));
    await add('registration', ((r: { value?: unknown }) => {
      if (typeof r?.value !== 'string' || r.value.length < 20) return;
      token = r.value;
      fan(tokenCbs, token);
    }) as (payload: never) => void);
    // Thiếu Firebase / Play Services: không có token, không báo lỗi cho người dùng
    await add('registrationError', (() => undefined) as (payload: never) => void);
    await add('pushNotificationActionPerformed', ((a: { notification?: { data?: unknown } }) => {
      const open = parsePushOpen(a?.notification?.data);
      if (open) fan(openCbs, open);
    }) as (payload: never) => void);
    await add('pushNotificationReceived', ((n: { title?: string; body?: string; data?: unknown }) => {
      const open = parsePushOpen(n?.data);
      const data = n?.data as { body?: unknown; title?: unknown } | undefined;
      const title = n?.title ?? data?.title;
      const body = n?.body ?? data?.body;
      if (!open) return;
      fan(recvCbs, {
        ...open,
        ...(typeof title === 'string' ? { title } : {}),
        ...(typeof body === 'string' ? { body } : {})
      });
    }) as (payload: never) => void);
  }

  return {
    async pushPermission() {
      if (!deps.supported()) return 'unsupported';
      try {
        const s = (await (await load()).p.checkPermissions()).receive;
        return s === 'granted' ? 'granted' : s === 'denied' ? 'denied' : 'prompt';
      } catch {
        return 'unsupported';
      }
    },
    async registerPush(prompt = true) {
      if (!deps.supported()) return 'unsupported';
      let p: PushPluginLike;
      try {
        p = (await load()).p;
      } catch {
        return 'unsupported';
      }
      try {
        let state = (await p.checkPermissions()).receive;
        if (prompt && (state === 'prompt' || state === 'prompt-with-rationale')) state = (await p.requestPermissions()).receive;
        if (state !== 'granted') return 'denied';
      } catch {
        return 'denied';
      }
      try {
        // Nghe TRƯỚC khi register để không lỡ token / thông báo mở app nguội
        listening ??= listen(p).catch((e) => {
          listening = undefined;
          throw e;
        });
        await listening;
        if (deps.configured && !(await deps.configured().catch(() => false))) return 'granted';
        await p.register();
      } catch {
        /* thiếu Firebase: quyền đã cấp nhưng chưa có token — app chạy bình thường */
      }
      return 'granted';
    },
    onPushToken(cb) {
      tokenCbs.add(cb);
      if (token) {
        try {
          cb(token);
        } catch {
          /* bỏ qua */
        }
      }
      return () => void tokenCbs.delete(cb);
    },
    onPushOpen(cb) {
      openCbs.add(cb);
      return () => void openCbs.delete(cb);
    },
    onPushReceived(cb) {
      recvCbs.add(cb);
      return () => void recvCbs.delete(cb);
    },
    getPushToken: () => token,
    async unregisterPush() {
      if (!deps.supported() || !plugin) return undefined;
      const old = token;
      token = undefined;
      const hs = handles;
      handles = [];
      listening = undefined;
      for (const h of hs) await Promise.resolve(h.remove()).catch(() => undefined);
      // Thiếu Firebase: unregister() cũng ném IllegalStateException ở luồng nền và SẬP app, như register()
      if (deps.configured && !(await deps.configured().catch(() => false))) return old;
      try {
        await plugin.unregister();
      } catch {
        /* đã hủy rồi */
      }
      return old;
    }
  };
}

const supportedNow = (): boolean => Capacitor.getPlatform() === 'android';

interface PushSupportPlugin {
  isConfigured(): Promise<{ configured: boolean }>;
  readConsent(input: { owner: string }): Promise<{ consentId: string; pending: string[]; hasRecord: boolean }>;
  grantConsent(input: { owner: string }): Promise<{ consentId: string }>;
  revokeConsent(): Promise<void>;
  confirmRevocation(input: { owner: string; consentId: string }): Promise<void>;
  readAnnouncementConsent(input: { owner: string }): Promise<{ consentId: string; pending: string[]; hasRecord: boolean }>;
  grantAnnouncementConsent(input: { owner: string }): Promise<{ consentId: string }>;
  revokeAnnouncementConsent(): Promise<void>;
  confirmAnnouncementRevocation(input: { owner: string; consentId: string }): Promise<void>;
}

const support = () => registerPlugin<PushSupportPlugin>('PushSupport');
export const pushConsent = {
  configured: async () => supportedNow() && (await support().isConfigured()).configured,
  read: (owner: string) => support().readConsent({ owner }),
  grant: async (owner: string) => (await support().grantConsent({ owner })).consentId,
  revoke: () => support().revokeConsent(),
  confirm: (owner: string, consentId: string) => support().confirmRevocation({ owner, consentId }),
  // Tách yêu cầu quyền khỏi register(): có thể kiểm lại chủ phiên và ghi quyết định trước khi lấy token.
  request: async (): Promise<boolean> => {
    if (!supportedNow()) return false;
    return (await (await import('@capacitor/push-notifications')).PushNotifications.requestPermissions()).receive === 'granted';
  }
};

export const announcementConsent = {
  configured: pushConsent.configured,
  read: (owner: string) => support().readAnnouncementConsent({ owner }),
  grant: async (owner: string) => (await support().grantAnnouncementConsent({ owner })).consentId,
  revoke: () => support().revokeAnnouncementConsent(),
  confirm: (owner: string, consentId: string) => support().confirmAnnouncementRevocation({ owner, consentId }),
  request: pushConsent.request
};

// Plugin nạp LƯỜI: bản web không bao giờ tải mã này
const defaultBridge = createPush({
  supported: supportedNow,
  // Plugin nội bộ PushSupportPlugin.java; trả boolean thuần (không trả proxy qua Promise)
  configured: pushConsent.configured,
  plugin: async () => ({ plugin: (await import('@capacitor/push-notifications')).PushNotifications as unknown as PushPluginLike })
});

export const pushPermission = (): Promise<PushPermission | 'prompt'> => defaultBridge.pushPermission();
export const registerPush = (): Promise<PushPermission> => defaultBridge.registerPush(false);
export const onPushToken = defaultBridge.onPushToken;
export const onPushOpen = defaultBridge.onPushOpen;
export const onPushReceived = defaultBridge.onPushReceived;
export const getPushToken = defaultBridge.getPushToken;
export const unregisterPush = (): Promise<string | undefined> => defaultBridge.unregisterPush();
