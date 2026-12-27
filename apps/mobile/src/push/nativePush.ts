import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export type PushPermission = 'granted' | 'denied';
export type PushPermissionState = PushPermission | 'prompt';

export interface ConsentSnapshot {
  consentId: string;
  hasRecord: boolean;
  pending: string[];
}

export interface PushOpenEvent {
  type: 'msg' | 'call' | 'friend' | 'feedback' | 'announcement' | string;
  cid?: string;
  callId?: string;
  callKind?: 'voice' | 'video';
  path?: string;
  broadcastId?: string;
  title?: string;
  body?: string;
}

export interface CallActionEvent {
  action: 'answer' | 'decline';
  callId: string;
  consentId: string;
  conversationId?: string;
  video: boolean;
}

export interface PendingPushEvents {
  opens: PushOpenEvent[];
  callActions: CallActionEvent[];
}

interface NativePushModule {
  isConfigured(): Promise<boolean>;
  getPermissionStatus(): Promise<PushPermissionState>;
  requestPermission(): Promise<boolean>;
  openAppSettings(): Promise<boolean>;
  register(): Promise<string | null>;
  unregister(): Promise<void>;
  readConsent(owner: string): Promise<ConsentSnapshot>;
  grantConsent(owner: string): Promise<string>;
  revokeConsent(): Promise<void>;
  confirmRevocation(owner: string, consentId: string): Promise<void>;
  readAnnouncementConsent(owner: string): Promise<ConsentSnapshot>;
  grantAnnouncementConsent(owner: string): Promise<string>;
  revokeAnnouncementConsent(): Promise<void>;
  confirmAnnouncementRevocation(owner: string, consentId: string): Promise<void>;
  consumePendingEvents(): Promise<PendingPushEvents>;
  minimizeApp(): Promise<void>;
  addListener?(eventName: string): void;
  removeListeners?(count: number): void;
}

const getNative = (): NativePushModule | undefined => {
  if (Platform.OS !== 'android') return undefined;
  return NativeModules?.CuTitPush as NativePushModule | undefined;
};

let emitter: NativeEventEmitter | undefined;
const getEmitter = (): NativeEventEmitter | undefined => {
  const mod = getNative();
  if (!mod || typeof NativeEventEmitter !== 'function') return undefined;
  emitter ??= new NativeEventEmitter(mod as never);
  return emitter;
};

const EMPTY_CONSENT: ConsentSnapshot = { consentId: '', hasRecord: false, pending: [] };
const NOOP = () => undefined;

export interface PushConsentNative {
  configured(): Promise<boolean>;
  read(owner: string): Promise<ConsentSnapshot>;
  grant(owner: string): Promise<string>;
  revoke(): Promise<void>;
  confirm(owner: string, consentId: string): Promise<void>;
  request(): Promise<boolean>;
}

export const socialPushNative: PushConsentNative = {
  configured: async () => (await getNative()?.isConfigured().catch(() => false)) ?? false,
  read: async owner => (await getNative()?.readConsent(owner).catch(() => EMPTY_CONSENT)) ?? EMPTY_CONSENT,
  grant: async owner => (await getNative()?.grantConsent(owner)) ?? '',
  revoke: async () => { await getNative()?.revokeConsent().catch(() => undefined); },
  confirm: async (owner, consentId) => { await getNative()?.confirmRevocation(owner, consentId).catch(() => undefined); },
  request: async () => (await getNative()?.requestPermission().catch(() => false)) ?? false,
};

export const announcementPushNative: PushConsentNative = {
  configured: async () => (await getNative()?.isConfigured().catch(() => false)) ?? false,
  read: async owner => (await getNative()?.readAnnouncementConsent(owner).catch(() => EMPTY_CONSENT)) ?? EMPTY_CONSENT,
  grant: async owner => (await getNative()?.grantAnnouncementConsent(owner)) ?? '',
  revoke: async () => { await getNative()?.revokeAnnouncementConsent().catch(() => undefined); },
  confirm: async (owner, consentId) => { await getNative()?.confirmAnnouncementRevocation(owner, consentId).catch(() => undefined); },
  request: async () => (await getNative()?.requestPermission().catch(() => false)) ?? false,
};

export const nativePush = {
  isConfigured: async (): Promise<boolean> =>
    (await getNative()?.isConfigured().catch(() => false)) ?? false,
  permissionStatus: async (): Promise<PushPermissionState> =>
    (await getNative()?.getPermissionStatus().catch(() => 'denied')) ?? 'denied',
  openAppSettings: async (): Promise<boolean> =>
    (await getNative()?.openAppSettings().catch(() => false)) ?? false,
  registerPush: async (): Promise<PushPermission | 'unavailable'> => {
    const mod = getNative();
    if (!mod) return 'unavailable';
    if (!(await mod.isConfigured().catch(() => false))) return 'unavailable';
    const status = await mod.getPermissionStatus().catch(() => 'denied' as const);
    if (status !== 'granted') return 'denied';
    const token = await mod.register().catch(() => null);
    return token ? 'granted' : 'unavailable';
  },
  unregisterPush: async (): Promise<void> => {
    await getNative()?.unregister().catch(() => undefined);
  },
  consumePendingEvents: async (): Promise<PendingPushEvents> =>
    (await getNative()?.consumePendingEvents().catch(() => ({ opens: [], callActions: [] }))) ?? {
      opens: [],
      callActions: [],
    },
  minimizeApp: async (): Promise<void> => {
    await getNative()?.minimizeApp().catch(() => undefined);
  },
  onPushToken: (cb: (token: string) => void): (() => void) => {
    const em = getEmitter();
    if (!em) return NOOP;
    const sub = em.addListener('cutit:pushToken', (raw: unknown) => {
      const e = raw as { token?: string } | null | undefined;
      if (typeof e?.token === 'string' && e.token) cb(e.token);
    });
    return () => sub.remove();
  },
  onPushReceived: (cb: (event: PushOpenEvent) => void): (() => void) => {
    const em = getEmitter();
    if (!em) return NOOP;
    const sub = em.addListener('cutit:pushReceived', (raw: unknown) => {
      if (raw && typeof raw === 'object') cb(raw as PushOpenEvent);
    });
    return () => sub.remove();
  },
  onPushOpen: (cb: (event: PushOpenEvent) => void): (() => void) => {
    const em = getEmitter();
    if (!em) return NOOP;
    const sub = em.addListener('cutit:pushOpen', (raw: unknown) => {
      if (raw && typeof raw === 'object') cb(raw as PushOpenEvent);
    });
    return () => sub.remove();
  },
  onCallAction: (cb: (event: CallActionEvent) => void): (() => void) => {
    const em = getEmitter();
    if (!em) return NOOP;
    const sub = em.addListener('cutit:callAction', (raw: unknown) => {
      if (raw && typeof raw === 'object') cb(raw as CallActionEvent);
    });
    return () => sub.remove();
  },
};
