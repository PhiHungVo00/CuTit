import { AppState } from 'react-native';
import { request, send } from '@vietlearning/api-client';
import { createSocialRest } from '@vietlearning/api-client/social';
import {
  AnnouncementOptInSchema,
  AnnouncementPrefResponseSchema,
  type AnnouncementOptIn,
  type AnnouncementPrefResponse,
} from '@vietlearning/contracts/api/broadcasts';
import { session } from '../auth/session';
import { getUiLanguage } from '../i18n';
import { getNativeAppBuild } from '../update/appInfo';
import { announcementPushNative, nativePush, socialPushNative } from './nativePush';
import {
  bannerTarget,
  createAnnouncementSync,
  createCallActionHandler,
  createPushConsent,
  createPushSync,
  pushOpenPath,
} from './pushLogic';

async function getAnnouncementPref(consentId?: string, signal?: AbortSignal): Promise<AnnouncementPrefResponse> {
  const q = consentId ? `?consentId=${encodeURIComponent(consentId)}` : '';
  return request(`/v1/push/preferences${q}`, {
    method: 'GET',
    signal,
    schema: AnnouncementPrefResponseSchema,
  });
}

async function setAnnouncementOptIn(input: AnnouncementOptIn, signal?: AbortSignal): Promise<void> {
  const body = AnnouncementOptInSchema.parse(input);
  await send('/v1/push/announcements', 'PUT', body, signal);
}

async function revokeAnnouncementConsent(consentId: string, signal?: AbortSignal): Promise<void> {
  await send(`/v1/push/announcements/${encodeURIComponent(consentId)}`, 'DELETE', undefined, signal);
}

const socialRest = createSocialRest();

let navigateFn: (route: string) => void = () => undefined;
let currentRouteFn: () => string = () => '/';

const getOwner = async (): Promise<string | null> => {
  const info = await session.info().catch(() => null);
  return info?.kind === 'account' ? info.userId : null;
};

const socialSync = createPushSync({
  push: nativePush,
  rest: async () => ({
    registerPushToken: socialRest.registerPushToken,
    revokePushConsent: async id => {
      const owner = await getOwner();
      if (!owner) return;
      await socialRest.revokePushConsent(id);
      if (owner === (await getOwner()) && !socialSync.registering(id)) {
        await socialPushNative.confirm(owner, id);
      }
    },
  }),
  canSend: id => socialPushController.canSend(id),
  canUnregister: () => !announcementPushController.active(),
  onRegistered: id => socialPushController.registered(id),
  appBuild: getNativeAppBuild,
  locale: () => getUiLanguage(),
  navigate: route => {
    if (socialPushController.active()) navigateFn(route);
  },
});

export const socialPushController = createPushConsent({
  enabled: true,
  owner: getOwner,
  native: socialPushNative,
  permission: () => nativePush.permissionStatus(),
  capability: () => socialRest.checkPushCapability(),
  revoke: id => socialRest.revokePushConsent(id),
  transport: socialSync,
});

const announcementSync = createAnnouncementSync({
  push: nativePush,
  rest: async () => ({
    setAnnouncementOptIn,
    revokeAnnouncementConsent: async id => {
      const owner = await getOwner();
      if (!owner) return;
      await revokeAnnouncementConsent(id);
      if (owner === (await getOwner()) && !announcementSync.registering(id)) {
        await announcementPushNative.confirm(owner, id);
      }
    },
  }),
  canSend: id => announcementPushController.canSend(id),
  canUnregister: () => !socialPushController.active(),
  onRegistered: id => announcementPushController.registered(id),
  appBuild: getNativeAppBuild,
  locale: () => getUiLanguage(),
});

export const announcementPushController = createPushConsent({
  enabled: true,
  owner: getOwner,
  native: announcementPushNative,
  permission: () => nativePush.permissionStatus(),
  capability: async () => {
    const pref = await getAnnouncementPref();
    if (!pref.available) {
      throw Object.assign(new Error('unavailable'), { code: 'provider_unavailable', status: 503 });
    }
  },
  revoke: id => revokeAnnouncementConsent(id),
  transport: announcementSync,
});

export interface PushBannerItem {
  id: number;
  title: string;
  body: string;
  route: string;
}

let bannerSeq = 0;
let activeBanner: PushBannerItem | null = null;
const bannerListeners = new Set<() => void>();

const setBanner = (next: PushBannerItem | null) => {
  activeBanner = next;
  for (const fn of bannerListeners) fn();
};

export const getActivePushBanner = () => activeBanner;
export const dismissPushBanner = () => setBanner(null);
export const subscribePushBanner = (fn: () => void) => {
  bannerListeners.add(fn);
  return () => {
    bannerListeners.delete(fn);
  };
};

let started = false;
let cleanupFns: Array<() => void> = [];
let announcementReady: Promise<void> = Promise.resolve();

export function openAnnouncementFromDeepLink(route: string) {
  void announcementReady.then(() => {
    if (announcementPushController.active()) navigateFn(route);
  });
}

/**
 * Khởi động một lần khi app mở: nối sự kiện chạm thông báo, nút trả lời/từ chối cuộc gọi,
 * biểu ngữ nền trước và đối chiếu đồng ý khi quay lại nền trước hoặc đổi tài khoản.
 * Thiếu google-services.json ⇒ controller tự ẩn/no-op, không bao giờ sập.
 */
export function startPushWiring(
  navigate: (route: string) => void,
  getCurrentRoute: () => string,
): () => void {
  navigateFn = navigate;
  currentRouteFn = getCurrentRoute;
  if (started) return () => undefined;
  started = true;

  const offBeforeEnd = session.onBeforeEnd(async () => {
    await Promise.all([socialPushController.disable(), announcementPushController.disable()]);
  });
  const offUser = session.onUserChange(event => {
    void socialPushController.onUserChange(event.reason);
    void announcementPushController.onUserChange(event.reason);
  });

  const socialReady = socialPushController.refresh();
  announcementReady = announcementPushController.refresh();

  socialSync.listenOpen();

  const handleOpen = (open: Parameters<typeof pushOpenPath>[0]) => {
    const path = pushOpenPath(open);
    if (!path) return;
    if (open.type === 'announcement') {
      openAnnouncementFromDeepLink(path);
    } else {
      void socialReady.then(() => {
        if (socialPushController.active()) navigateFn(path);
      });
    }
  };

  const offAnnouncementOpen = nativePush.onPushOpen(open => {
    if (open.type === 'announcement') handleOpen(open);
  });

  const handleCallAction = (event: Parameters<ReturnType<typeof createCallActionHandler>>[0]) => {
    void socialReady
      .then(async () => {
        const original = socialPushController.callGrant(event.consentId);
        if (!original || !(await original.valid()) || original.signal.aborted) return;
        await createCallActionHandler({
          grant: id => (id === event.consentId && !original.signal.aborted ? original : undefined),
          navigate: route => navigateFn(route),
          declineCall: async (callId, signal, owner) => {
            const info = await session.info();
            if (info?.kind === 'account' && info.userId === owner && !signal.aborted) {
              await socialRest.declineCall(callId, signal);
            }
          },
          minimize: () => nativePush.minimizeApp(),
        })(event);
      })
      .catch(() => undefined);
  };

  const offCallAction = nativePush.onCallAction(handleCallAction);

  const offReceived = nativePush.onPushReceived(event => {
    const allowed =
      event.type === 'announcement'
        ? announcementPushController.active()
        : socialPushController.active();
    if (!allowed) return;
    const to = bannerTarget(event, currentRouteFn());
    if (!to || (!event.title && !event.body)) return;
    setBanner({
      id: ++bannerSeq,
      title: event.title ?? '',
      body: event.body ?? '',
      route: to,
    });
  });

  // Tiêu thụ các sự kiện mở app nguội (từ thông báo / nút Trả lời / Từ chối).
  void nativePush.consumePendingEvents().then(pending => {
    for (const open of pending.opens) handleOpen(open);
    for (const call of pending.callActions) handleCallAction(call);
  });

  const appStateSub = AppState.addEventListener('change', state => {
    if (state === 'active') {
      void socialPushController.refresh();
      void announcementPushController.refresh();
    }
  });

  cleanupFns = [
    offBeforeEnd,
    offUser,
    offAnnouncementOpen,
    offCallAction,
    offReceived,
    () => appStateSub.remove(),
  ];

  return () => {
    for (const fn of cleanupFns) fn();
    cleanupFns = [];
    started = false;
  };
}
