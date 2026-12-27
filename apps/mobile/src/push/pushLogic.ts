import type {
  CallActionEvent,
  PushConsentNative,
  PushOpenEvent,
  PushPermission,
  PushPermissionState,
} from './nativePush';

/** Phải khớp ANNOUNCEMENT_TARGET_PATHS trong packages/contracts/src/api/chat-social.ts. */
export const ANNOUNCEMENT_PATHS: readonly string[] = [
  '/',
  '/luyen-tap-chung',
  '/hoi-thoai',
  '/ban-be',
  '/ho-so',
  '/cai-dat/quyen-rieng-tu',
  '/gop-y',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pushOpenPath(open: PushOpenEvent): string | null {
  switch (open.type) {
    case 'msg':
      return open.cid && UUID.test(open.cid) ? `/tin-nhan/${open.cid.toLowerCase()}` : null;
    case 'call':
      if (!open.callId || !UUID.test(open.callId)) return null;
      return `/goi/${open.callId.toLowerCase()}${open.callKind === 'video' ? '?video=1' : ''}`;
    case 'friend':
      return '/ban-be';
    case 'feedback':
      return '/gop-y';
    case 'announcement':
      return open.path && ANNOUNCEMENT_PATHS.includes(open.path) ? open.path : null;
    default:
      return null;
  }
}

export function bannerTarget(open: PushOpenEvent, currentRoute: string): string | null {
  const target = pushOpenPath(open);
  if (!target) return null;
  const normalizedCurrent = (currentRoute.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  const normalizedTarget = (target.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  return normalizedTarget === normalizedCurrent ? null : target;
}

export type PushView = 'off' | 'connecting' | 'on' | 'denied' | 'unavailable' | 'pending';

export interface PushSyncTransport {
  enable(consentId: string): Promise<PushPermission | 'unavailable'>;
  disable(): Promise<void>;
  onUserChange(reason: string): Promise<void>;
  registering(consentId: string): boolean;
}

export interface PushConsentDeps {
  enabled: boolean;
  owner(): Promise<string | null>;
  native: PushConsentNative;
  permission(): Promise<PushPermissionState>;
  capability(): Promise<unknown>;
  revoke(consentId: string): Promise<unknown>;
  transport: PushSyncTransport;
}

export interface PushConsentController {
  subscribe(fn: () => void): () => void;
  state(): PushView;
  active(): boolean;
  configured(): boolean;
  enable(): Promise<void>;
  disable(): Promise<void>;
  refresh(): Promise<void>;
  registered(consentId: string): void;
  callGrant(consentId: string): { owner: string; signal: AbortSignal; valid(): Promise<boolean> } | undefined;
  canSend(consentId: string): Promise<boolean>;
  onUserChange(reason: string): Promise<void>;
}

/**
 * Máy trạng thái đồng ý thông báo đẩy tách riêng cho từng loại (chat/cuộc gọi vs thông báo hàng loạt).
 * Chép logic an toàn từ apps/host-shell/src/native/pushConsent.ts.
 */
export function createPushConsent(deps: PushConsentDeps): PushConsentController {
  let state: PushView = 'off';
  let current: { owner: string; id: string } | undefined;
  let configured = false;
  let generation = 0;
  let actions: AbortController | undefined;
  let acknowledged: string | undefined;
  let ongoing: Promise<void> | undefined;
  const subscribers = new Set<() => void>();

  const emit = () => {
    for (const fn of subscribers) fn();
  };
  const update = (next: PushView) => {
    state = next;
    emit();
  };
  const setConfigured = (next: boolean) => {
    if (configured !== next) {
      configured = next;
      emit();
    }
  };

  async function clean(owner: string) {
    const { pending } = await deps.native.read(owner);
    for (const id of pending) {
      if (owner !== (await deps.owner())) return;
      await deps.revoke(id);
      if (owner === (await deps.owner()) && !deps.transport.registering(id)) {
        await deps.native.confirm(owner, id);
      }
    }
  }

  async function disable(to: PushView = 'off') {
    const mine = ++generation;
    current = undefined;
    actions?.abort();
    actions = undefined;
    acknowledged = undefined;
    ongoing = undefined;
    update(to);
    const local = deps.native.revoke();
    const stop = deps.transport.disable();
    try {
      await local;
      await stop;
      const owner = await deps.owner();
      if (owner && mine === generation) await clean(owner);
    } catch {
      if (mine === generation) update('pending');
    }
  }

  async function reconcile(explicit: boolean) {
    const mine = generation;
    const isConfigured = await deps.native.configured();
    if (mine !== generation) return;
    setConfigured(isConfigured);
    const owner = await deps.owner();
    if (mine !== generation) return;
    const saved = await deps.native.read(owner ?? '');
    if (mine !== generation) return;
    if (owner && saved.pending.length) {
      void clean(owner)
        .then(() => {
          if (mine === generation && !current && state === 'pending') update('off');
        })
        .catch(() => {
          if (mine === generation && !current) update('pending');
        });
    }
    if (!owner || !deps.enabled || (!saved.consentId && saved.hasRecord)) {
      if (saved.hasRecord || current) await disable();
      return;
    }
    if (!isConfigured) {
      if (saved.hasRecord || current) await disable('unavailable');
      else update('unavailable');
      return;
    }
    if (!explicit && !saved.consentId) return;
    let permission = await deps.permission();
    if (mine !== generation) return;
    if (!explicit && permission !== 'granted') return disable('denied');
    const connected =
      current?.owner === owner &&
      current.id === saved.consentId &&
      acknowledged === current.id;
    if (!connected) update('connecting');
    try {
      await deps.capability();
    } catch (err) {
      if (mine !== generation) return;
      const e = err as { status?: number; code?: string };
      if (
        saved.consentId &&
        ([403, 404, 503].includes(e.status ?? 0) ||
          e.code === 'provider_unavailable' ||
          e.code === 'chat_disabled')
      ) {
        await disable('unavailable');
      } else {
        if (saved.consentId) current = { owner, id: saved.consentId };
        update('unavailable');
      }
      return;
    }
    if (mine !== generation || owner !== (await deps.owner()) || mine !== generation) return;
    if (connected) {
      update('on');
      return;
    }
    if (explicit && permission === 'prompt') {
      permission = (await deps.native.request()) ? 'granted' : 'denied';
    }
    if (mine !== generation) return;
    if (permission !== 'granted') {
      await disable(permission === 'denied' ? 'denied' : 'unavailable');
      return;
    }
    const id = saved.consentId || (explicit ? await deps.native.grant(owner) : '');
    if (mine !== generation) return;
    if (!id || owner !== (await deps.owner())) {
      await disable('denied');
      return;
    }
    if (mine !== generation) return;
    current = { owner, id };
    const result = await deps.transport.enable(id);
    if (result !== 'granted' && mine === generation) {
      await disable(result === 'denied' ? 'denied' : 'unavailable');
    }
  }

  function refresh(explicit = false): Promise<void> {
    if (ongoing) return ongoing;
    const mine = generation;
    const work = reconcile(explicit)
      .catch(() => {
        if (mine === generation) return disable('unavailable');
      })
      .finally(() => {
        if (ongoing === work) ongoing = undefined;
      });
    ongoing = work;
    return work;
  }

  return {
    subscribe(fn) {
      subscribers.add(fn);
      return () => void subscribers.delete(fn);
    },
    state: () => state,
    active: () => Boolean(current),
    configured: () => configured,
    enable: () => refresh(true),
    disable: () => disable(),
    refresh: () => refresh(false),
    registered(consentId) {
      if (current?.id === consentId) {
        acknowledged = consentId;
        update('on');
      }
    },
    callGrant(consentId) {
      if (!consentId || current?.id !== consentId) return undefined;
      const owner = current.owner;
      const { signal } = (actions ??= new AbortController());
      const valid = async () => {
        if (signal.aborted || current?.id !== consentId || owner !== (await deps.owner())) {
          return false;
        }
        const local = await deps.native.read(owner);
        return (
          local.consentId === consentId &&
          owner === (await deps.owner()) &&
          !signal.aborted &&
          current?.id === consentId &&
          current.owner === owner
        );
      };
      return { owner, signal, valid };
    },
    async canSend(consentId) {
      const grant = current;
      if (!grant || grant.id !== consentId || grant.owner !== (await deps.owner())) return false;
      return (await deps.native.read(grant.owner)).consentId === consentId && grant === current;
    },
    async onUserChange(reason) {
      if (reason === 'password-changed' && current && (await deps.owner()) === current.owner) {
        await deps.transport.onUserChange(reason);
      } else {
        await disable();
      }
    },
  };
}

export interface SocialPushRest {
  registerPushToken(input: {
    optIn: true;
    consentId: string;
    token: string;
    platform: 'android';
    appBuild: number;
    locale: 'vi' | 'en';
    callActions: boolean;
  }): Promise<unknown>;
  revokePushConsent(consentId: string): Promise<unknown>;
}

export interface PushSyncDeps {
  push: {
    registerPush(): Promise<PushPermission | 'unavailable'>;
    onPushToken(cb: (token: string) => void): () => void;
    onPushOpen(cb: (open: PushOpenEvent) => void): () => void;
    unregisterPush(): Promise<void>;
    permissionStatus(): Promise<PushPermissionState>;
  };
  rest(): Promise<SocialPushRest>;
  appBuild(): number;
  locale(): 'vi' | 'en';
  navigate(route: string): void;
  onRegistered?(consentId: string): void;
  canSend(consentId: string): Promise<boolean>;
  canUnregister?(): boolean;
}

const RETRY_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000];

export function createPushSync(deps: PushSyncDeps) {
  let active: string | undefined;
  let sent: string | undefined;
  const posting = new Map<string, number>();
  let offToken: (() => void) | undefined;
  let offOpen: (() => void) | undefined;
  let enabling: Promise<PushPermission | 'unavailable'> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let gen = 0;

  const cancelRetry = () => {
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
        await rest.registerPushToken({
          consentId,
          optIn: true,
          token,
          platform: 'android',
          appBuild: deps.appBuild(),
          locale: deps.locale(),
          callActions: true,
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
        await rest.revokePushConsent(consentId);
      }
    } catch {
      if (mine === gen && attempt < RETRY_MS.length) {
        retryTimer = setTimeout(() => void sendToken(token, attempt + 1), RETRY_MS[attempt]);
      }
    }
  };

  return {
    registering: (id: string) => posting.has(id),
    enable(consentId: string): Promise<PushPermission | 'unavailable'> {
      if (!consentId) return Promise.resolve('denied');
      if (active !== consentId) {
        gen++;
        cancelRetry();
        active = consentId;
        sent = undefined;
      }
      return (enabling ??= (async () => {
        offToken ??= deps.push.onPushToken(token => void sendToken(token));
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
    listenOpen() {
      offOpen ??= deps.push.onPushOpen(open => {
        const path = pushOpenPath(open);
        if (path && open.type !== 'announcement') deps.navigate(path);
      });
    },
    async onUserChange(reason: string) {
      if (reason !== 'password-changed') return this.disable();
      sent = undefined;
      gen++;
      cancelRetry();
      const id = active;
      if (id && (await deps.push.permissionStatus()) === 'granted' && active === id) {
        await this.enable(id).catch(() => undefined);
      }
    },
    async disable() {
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
          /* vẫn hủy đăng ký ở FCM bên dưới nếu kênh kia cũng tắt */
        }
      }
      if (mine !== gen) return;
      if (!deps.canUnregister || deps.canUnregister()) {
        await deps.push.unregisterPush();
      }
    },
  };
}

export interface AnnouncementPushRest {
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
  push: {
    registerPush(): Promise<PushPermission | 'unavailable'>;
    onPushToken(cb: (token: string) => void): () => void;
    permissionStatus(): Promise<PushPermissionState>;
    unregisterPush(): Promise<void>;
  };
  rest(): Promise<AnnouncementPushRest>;
  appBuild(): number;
  locale(): 'vi' | 'en';
  onRegistered?(consentId: string): void;
  canSend(consentId: string): Promise<boolean>;
  canUnregister?(): boolean;
}

export function createAnnouncementSync(deps: AnnouncementSyncDeps) {
  let active: string | undefined;
  let sent: string | undefined;
  const posting = new Map<string, number>();
  let offToken: (() => void) | undefined;
  let enabling: Promise<PushPermission | 'unavailable'> | undefined;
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
          announcementCapable: true,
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
      /* giữ trạng thái chưa xác nhận; thử lại khi mở lại hoặc có mạng */
    }
  };

  return {
    registering: (id: string) => posting.has(id),
    enable(consentId: string): Promise<PushPermission | 'unavailable'> {
      if (!consentId) return Promise.resolve('denied');
      if (active !== consentId) {
        gen++;
        active = consentId;
        sent = undefined;
      }
      return (enabling ??= (async () => {
        offToken ??= deps.push.onPushToken(token => void sendToken(token));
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
    async onUserChange(reason: string) {
      if (reason !== 'password-changed') return this.disable();
      sent = undefined;
      gen++;
      const id = active;
      if (id && (await deps.push.permissionStatus()) === 'granted' && active === id) {
        await this.enable(id).catch(() => undefined);
      }
    },
    async disable() {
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
      if (deps.canUnregister?.()) {
        await deps.push.unregisterPush();
      }
    },
  };
}

export interface CallActionHandlerDeps {
  grant(id: string): { owner: string; signal: AbortSignal; valid(): Promise<boolean> } | undefined;
  navigate(route: string): void;
  declineCall(callId: string, signal: AbortSignal, owner: string): Promise<unknown>;
  minimize(): Promise<unknown>;
  wait?(ms: number): Promise<unknown>;
}

const DECLINE_RETRY_MS = [1_000, 3_000];

export function createCallActionHandler(deps: CallActionHandlerDeps) {
  const wait = deps.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  return async (action: CallActionEvent): Promise<void> => {
    const grant = deps.grant(action.consentId);
    if (!grant) return;
    const valid = () => grant.valid().catch(() => false);
    if (action.action === 'answer') {
      if (!(await valid()) || grant.signal.aborted) return;
      const base = pushOpenPath({
        type: 'call',
        callId: action.callId,
        callKind: action.video ? 'video' : 'voice',
      });
      if (base) {
        const sep = base.includes('?') ? '&' : '?';
        deps.navigate(`${base}${sep}accept=1`);
      }
      return;
    }
    for (let attempt = 0; ; attempt++) {
      if (!(await valid()) || grant.signal.aborted) return;
      try {
        await deps.declineCall(action.callId, grant.signal, grant.owner);
        break;
      } catch {
        if (attempt >= DECLINE_RETRY_MS.length) break;
        await wait(DECLINE_RETRY_MS[attempt]);
      }
    }
    if ((await valid()) && !grant.signal.aborted) {
      await deps.minimize().catch(() => undefined);
    }
  };
}
