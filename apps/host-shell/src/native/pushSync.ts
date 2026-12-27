import { captureCallHint } from './callHint';
import { ANNOUNCEMENT_PATHS, type PushBridge, type PushOpen, type PushPermission } from '@vietlearning/native/push';

/**
 * Nối cầu nối push (packages/native) với Gateway (Dự án 4, Task 11). Tách khỏi plugin để test được:
 * mọi phụ thuộc (REST, ngôn ngữ, điều hướng) được truyền vào.
 *
 * - `enable(consentId)`: chỉ sau khi có quyền và quyết định riêng của chủ phiên; mỗi token (mới hoặc đổi) ⇒ POST `/v1/chat/push-tokens`. Token đã gửi thành công
 *   thì không gửi lại. Gateway lỗi ⇒ im lặng (thử lại ở token kế tiếp / lần mở app sau), không chặn người dùng.
 * - `disable()`: đăng xuất / xóa tài khoản ⇒ DELETE token ở server TRƯỚC (cần phiên còn hiệu lực), rồi hủy ở FCM.
 *   Lỗi mạng ⇒ vẫn hủy ở FCM và xóa nhớ tạm; token mồ côi ở server tự bị dọn khi FCM trả UNREGISTERED.
 * - Chạm thông báo / deep link ⇒ `pushOpenPath` ⇒ `navigate`.
 */

export interface PushRest {
  registerPushToken(input: { optIn: true; consentId: string; token: string; platform: 'android'; appBuild: number; locale: 'vi' | 'en'; callActions: boolean }): Promise<unknown>;
  revokePushConsent(consentId: string): Promise<unknown>;
}

export interface PushSyncDeps {
  push: Pick<PushBridge, 'registerPush' | 'onPushToken' | 'onPushOpen' | 'unregisterPush' | 'getPushToken' | 'pushPermission'>;
  rest: () => Promise<PushRest>;
  appBuild: () => number;
  locale: () => 'vi' | 'en';
  navigate: (path: string) => void;
  onRegistered?: (consentId: string) => void;
  canSend: (consentId: string) => Promise<boolean>;
  /** false = kênh push khác (thông báo hàng loạt) vẫn đang bật, không hủy đăng ký FCM chung. */
  canUnregister?: () => boolean;
}

/** Đích điều hướng của một thông báo / deep link; không rõ ⇒ null (giữ nguyên màn hiện tại). */
export function pushOpenPath(o: PushOpen): string | null {
  switch (o.type) {
    case 'msg':
      return o.cid ? `/tin-nhan/${encodeURIComponent(o.cid)}` : null;
    case 'call':
      return o.callId ? `/goi/${encodeURIComponent(o.callId)}${o.callKind === 'video' ? '?video=1' : ''}` : null;
    case 'friend':
      return '/ban-be';
    case 'feedback':
      return '/gop-y';
    case 'announcement':
      return o.path && ANNOUNCEMENT_PATHS.includes(o.path) ? o.path : null;
    default:
      return null;
  }
}

/** Biểu ngữ trong app (thông báo đến lúc nền trước): đích khi bấm; đang xem đúng màn đó ⇒ null (không hiện). */
export function bannerTarget(o: PushOpen, currentPath: string): string | null {
  const p = pushOpenPath(o);
  return p && p.split('?')[0] !== currentPath.replace(/\/+$/, '') ? p : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mã mời Gateway trả dạng ABCD-EFGH (có gạch nối); InviteScreen chuẩn hóa lại
const INVITE = /^[A-Za-z0-9][A-Za-z0-9-]{2,38}[A-Za-z0-9]$/;

/**
 * Deep link `becutit://chat/<cid>`, `becutit://call/<callId>`, `becutit://moi/<MÃ>` ⇒ route của Host.
 * Dữ liệu ngoài: chỉ nhận đúng scheme, đúng một đoạn đường dẫn, id đúng dạng; còn lại ⇒ null.
 */
export function deepLinkPath(url: string): string | null {
  const appMatch = /^becutit:\/\/app(\/[^?#]*)?(?:[?#].*)?$/i.exec(url);
  if (appMatch) {
    const p = appMatch[1] || '/';
    return ANNOUNCEMENT_PATHS.includes(p) ? p : null;
  }
  const m = /^becutit:\/\/([a-z]+)\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(url);
  if (!m) return null;
  const [, host, arg] = m;
  switch (host.toLowerCase()) {
    case 'chat':
      return UUID.test(arg) ? `/tin-nhan/${arg}` : null;
    case 'call':
      // loại cuộc gọi đi theo query (`?kind=video` hoặc `?video=1`), cùng dạng route với pushOpenPath
      return UUID.test(arg) ? pushOpenPath({ type: 'call', callId: arg, callKind: /[?&](?:kind=video|video=1)(?:[&#]|$)/.test(url) ? 'video' : 'voice' }) : null;
    case 'moi':
      return INVITE.test(arg) ? `/moi/${arg}` : null;
    default:
      return null;
  }
}

export interface CallActionDeps {
  grant: (id: string) => { owner: string; signal: AbortSignal; valid: () => Promise<boolean> } | undefined;
  navigate: (path: string) => void;
  declineCall: (callId: string, signal: AbortSignal, owner: string) => Promise<unknown>;
  /** đưa app xuống nền sau khi từ chối: người dùng không định mở app */
  minimize: () => Promise<unknown>;
  wait?: (ms: number) => Promise<unknown>;
}

/**
 * Chỉ tài khoản thật mới được mời vào cuộc gọi. Đã đăng xuất mà vẫn gọi API thì phiên tự TẠO tài khoản khách
 * (api-client `getToken`) ⇒ kiểm phiên đã lưu trước; không phải tài khoản ⇒ không gọi mạng.
 */
export function createDeclineCall(auth: { info(): Promise<{ kind: 'guest' | 'account'; userId?: string } | null> }, send: (callId: string, signal: AbortSignal) => Promise<unknown>) {
  return async (callId: string, signal: AbortSignal, owner: string): Promise<void> => {
    const info = await auth.info();
    if (info?.kind === 'account' && info.userId === owner && !signal.aborted) await send(callId, signal);
  };
}

/** mở app nguội: phiên/mạng có thể chưa sẵn; vẫn nằm trong 45 giây đổ chuông */
const DECLINE_RETRY_MS = [1_000, 3_000];

/**
 * Nút trên thông báo cuộc gọi đến (spec 8.4). Trả lời ⇒ màn gọi (màn đó xin quyền nếu thiếu). Từ chối ⇒ báo Gateway bằng
 * phiên đang đăng nhập (native không giữ token) rồi thu app. Hỏng hẳn ⇒ bỏ: người gọi nhận "không trả lời" sau 45 giây.
 */
export function createCallActionHandler(deps: CallActionDeps) {
  const wait = deps.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  return async (a: { action: 'answer' | 'decline'; callId: string; consentId: string; conversationId?: string; video: boolean; inApp?: boolean }): Promise<void> => {
    const grant = deps.grant(a.consentId);
    if (!grant) return;
    const valid = () => grant.valid().catch(() => false);
    if (a.action === 'answer') {
      const owner = async () => await valid() && !grant.signal.aborted ? grant.owner : null;
      const ok = a.conversationId ? await captureCallHint(a.callId, a.conversationId, owner) : await valid();
      if (!ok || grant.signal.aborted) return;
      const p = pushOpenPath({ type: 'call', callId: a.callId, callKind: a.video ? 'video' : 'voice' });
      if (p) deps.navigate(p);
      return;
    }
    for (let attempt = 0; ; attempt++) {
      if (!await valid() || grant.signal.aborted) return;
      try {
        await deps.declineCall(a.callId, grant.signal, grant.owner);
        break;
      } catch {
        if (attempt >= DECLINE_RETRY_MS.length) break;
        await wait(DECLINE_RETRY_MS[attempt]);
      }
    }
    if (!a.inApp && await valid() && !grant.signal.aborted) await deps.minimize().catch(() => undefined);
  };
}

export function createPushSync(deps: PushSyncDeps) {
  let active: string | undefined;
  let sent: string | undefined;
  // Không xác nhận đã xóa khi một POST cùng mã vẫn có thể ghi lại sau DELETE.
  const posting = new Map<string, number>();
  let offToken: (() => void) | undefined;
  let offOpen: (() => void) | undefined;
  let enabling: Promise<PushPermission> | undefined;

  // Gateway từ chối khi chưa đủ điều kiện chat (chưa đặt handle) hoặc lỗi mạng: thử lại lùi dần vài lần để người
  // vừa hoàn tất cổng điều kiện vẫn nhận push mà không phải mở lại app. Hủy khi đăng xuất / có token mới.
  const RETRY_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000];
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  // Thế hệ: tăng ở disable(); kết quả/thử lại của lần gửi thuộc thế hệ cũ bị bỏ (đăng xuất giữa chừng)
  let gen = 0;
  const cancelRetry = (): void => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = undefined;
  };
  const sendToken = async (token: string, attempt = 0): Promise<void> => {
    const consentId = active;
    if (!consentId || token === sent) return;
    cancelRetry();
    const mine = gen;
    try {
      const rest = await deps.rest();
      if (mine !== gen || !(await deps.canSend(consentId)) || mine !== gen) return;
      posting.set(consentId, (posting.get(consentId) ?? 0) + 1);
      try {
        await rest.registerPushToken({ consentId, optIn: true, token, platform: 'android', appBuild: deps.appBuild(), locale: deps.locale(), callActions: true });
      } finally {
        const left = (posting.get(consentId) ?? 1) - 1;
        if (left) posting.set(consentId, left);
        else posting.delete(consentId);
      }
      if (mine === gen) {
        sent = token;
        deps.onRegistered?.(consentId);
      } else if (active !== consentId) {
        // POST có thể về sau lúc Tắt. Chỉ thu đúng mã cũ, không xóa token đã đổi chủ.
        await rest.revokePushConsent(consentId);
      }
    } catch {
      if (mine === gen && attempt < RETRY_MS.length) retryTimer = setTimeout(() => void sendToken(token, attempt + 1), RETRY_MS[attempt]);
    }
  };

  return {
    registering: (id: string): boolean => posting.has(id),
    /** Gọi khi người dùng đủ điều kiện chat và đã thấy lời giải thích. Gọi nhiều lần an toàn. */
    enable(consentId: string): Promise<PushPermission> {
      if (!consentId) return Promise.resolve('denied');
      if (active !== consentId) {
        gen++;
        cancelRetry();
        active = consentId;
        sent = undefined;
      }
      return (enabling ??= (async () => {
        offToken ??= deps.push.onPushToken((t) => void sendToken(t));
        const r = await deps.push.registerPush();
        if (r !== 'granted') {
          offToken?.();
          offToken = undefined;
        }
        return r;
      })().finally(() => {
        enabling = undefined;
      }));
    },
    /** Nghe chạm thông báo ngay từ lúc khởi động (kể cả khi chưa xin quyền: mở app nguội cần nó). */
    listenOpen(): void {
      offOpen ??= deps.push.onPushOpen((o) => {
        const p = pushOpenPath(o);
        if (p) deps.navigate(p);
      });
    },
    /** Chỉ cùng tài khoản đã đồng ý mới được khôi phục sau đổi mật khẩu. */
    async onUserChange(reason: string): Promise<void> {
      if (reason !== 'password-changed') return this.disable();
      sent = undefined;
      gen++;
      cancelRetry();
      await this.onEligible();
    },
    async onEligible(): Promise<void> {
      const id = active;
      if (id && (await deps.push.pushPermission()) === 'granted' && active === id) await this.enable(id).catch(() => undefined);
    },
    async disable(): Promise<void> {
      const consentId = active;
      active = undefined;
      const mine = ++gen;
      cancelRetry();
      offToken?.();
      offToken = undefined;
      sent = undefined;
      if (consentId) {
        try {
          await (await deps.rest()).revokePushConsent(consentId);
        } catch {
          /* vẫn hủy ở FCM bên dưới */
        }
      }
      // Trong lúc chờ DELETE, phiên mới có thể đã đăng ký lại: lần hủy cũ không được xóa đăng ký của phiên mới
      if (mine !== gen) return;
      if (!deps.canUnregister || deps.canUnregister()) await deps.push.unregisterPush();
    }
  };
}

export interface AnnouncementRest {
  setAnnouncementOptIn(input: {
    optIn: true;
    consentId: string;
    token: string;
    platform: 'android';
    appBuild: number;
    locale: 'vi' | 'en';
    announcementCapable: true;
  }): Promise<unknown>;
  revokeAnnouncementConsent(consentId: string): Promise<unknown>;
}

export interface AnnouncementSyncDeps {
  push: Pick<PushBridge, 'registerPush' | 'onPushToken' | 'pushPermission' | 'unregisterPush'>;
  rest: () => Promise<AnnouncementRest>;
  appBuild: () => number;
  locale: () => 'vi' | 'en';
  onRegistered?: (consentId: string) => void;
  canSend: (consentId: string) => Promise<boolean>;
  /** true = cả push chat/gọi cũng đã tắt ⇒ được phép hủy đăng ký FCM chung. */
  canUnregister?: () => boolean;
}

/**
 * Đồng bộ opt-in thông báo hàng loạt: tách riêng khỏi chat/gọi, KHÔNG gọi `unregisterPush()` khi tắt
 * để không làm đứt thông báo tin nhắn/cuộc gọi nếu người dùng vẫn đang bật.
 */
export function createAnnouncementSync(deps: AnnouncementSyncDeps) {
  let active: string | undefined;
  let sent: string | undefined;
  const posting = new Map<string, number>();
  let offToken: (() => void) | undefined;
  let enabling: Promise<PushPermission> | undefined;
  let gen = 0;

  const sendToken = async (token: string): Promise<void> => {
    const consentId = active;
    if (!consentId || token === sent) return;
    const mine = gen;
    try {
      const rest = await deps.rest();
      if (mine !== gen || !(await deps.canSend(consentId)) || mine !== gen) return;
      posting.set(consentId, (posting.get(consentId) ?? 0) + 1);
      try {
        await rest.setAnnouncementOptIn({
          optIn: true,
          consentId,
          token,
          platform: 'android',
          appBuild: deps.appBuild(),
          locale: deps.locale(),
          announcementCapable: true
        });
      } finally {
        const left = (posting.get(consentId) ?? 1) - 1;
        if (left) posting.set(consentId, left);
        else posting.delete(consentId);
      }
      if (mine === gen) {
        sent = token;
        deps.onRegistered?.(consentId);
      } else if (active !== consentId) {
        await rest.revokeAnnouncementConsent(consentId);
      }
    } catch {
      /* giữ trạng thái chưa xác nhận; thử lại khi mở lại màn hoặc có mạng */
    }
  };

  return {
    registering: (id: string): boolean => posting.has(id),
    enable(consentId: string): Promise<PushPermission> {
      if (!consentId) return Promise.resolve('denied');
      if (active !== consentId) {
        gen++;
        active = consentId;
        sent = undefined;
      }
      return (enabling ??= (async () => {
        offToken ??= deps.push.onPushToken((t) => void sendToken(t));
        const r = await deps.push.registerPush();
        if (r !== 'granted') {
          offToken?.();
          offToken = undefined;
        }
        return r;
      })().finally(() => {
        enabling = undefined;
      }));
    },
    async onUserChange(reason: string): Promise<void> {
      if (reason !== 'password-changed') return this.disable();
      sent = undefined;
      gen++;
      const id = active;
      if (id && (await deps.push.pushPermission()) === 'granted' && active === id) await this.enable(id).catch(() => undefined);
    },
    async disable(): Promise<void> {
      const consentId = active;
      active = undefined;
      const mine = ++gen;
      offToken?.();
      offToken = undefined;
      sent = undefined;
      if (consentId) {
        try {
          await (await deps.rest()).revokeAnnouncementConsent(consentId);
        } catch {
          /* hàng đợi native sẽ thu hồi lại khi có mạng */
        }
      }
      if (mine !== gen) return;
      if (deps.canUnregister?.()) await deps.push.unregisterPush();
    }
  };
}
