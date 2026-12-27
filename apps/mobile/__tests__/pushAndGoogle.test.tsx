import {
  bannerTarget,
  createAnnouncementSync,
  createCallActionHandler,
  createPushConsent,
  createPushSync,
  pushOpenPath,
} from '../src/push/pushLogic';
import { deepLinkRoute } from '../src/shell/deepLink';
import { isGoogleSignInAvailable, requestGoogleIdToken } from '../src/auth/googleSignIn';
import { NativeModules, Platform } from 'react-native';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

describe('pushOpenPath & bannerTarget & deepLinkRoute', () => {
  test('ánh xạ đúng các loại thông báo và chặn path/UUID sai', () => {
    expect(pushOpenPath({ type: 'msg', cid: UUID_1 })).toBe(`/tin-nhan/${UUID_1}`);
    expect(pushOpenPath({ type: 'msg', cid: 'not-a-uuid' })).toBeNull();
    expect(pushOpenPath({ type: 'call', callId: UUID_2, callKind: 'voice' })).toBe(`/goi/${UUID_2}`);
    expect(pushOpenPath({ type: 'call', callId: UUID_2, callKind: 'video' })).toBe(`/goi/${UUID_2}?video=1`);
    expect(pushOpenPath({ type: 'friend' })).toBe('/ban-be');
    expect(pushOpenPath({ type: 'feedback' })).toBe('/gop-y');
    expect(pushOpenPath({ type: 'announcement', path: '/luyen-tap-chung' })).toBe('/luyen-tap-chung');
    expect(pushOpenPath({ type: 'announcement', path: '/admin' })).toBeNull();
  });

  test('bannerTarget ẩn biểu ngữ khi đang ở đúng màn hình đích', () => {
    expect(bannerTarget({ type: 'msg', cid: UUID_1 }, `/tin-nhan/${UUID_1}`)).toBeNull();
    expect(bannerTarget({ type: 'msg', cid: UUID_1 }, '/')).toBe(`/tin-nhan/${UUID_1}`);
    expect(bannerTarget({ type: 'call', callId: UUID_2, callKind: 'video' }, `/goi/${UUID_2}`)).toBeNull();
    expect(bannerTarget({ type: 'announcement', path: '/ban-be' }, '/ho-so')).toBe('/ban-be');
  });

  test('deepLinkRoute hỗ trợ becutit://app theo danh sách cho phép', () => {
    expect(deepLinkRoute('becutit://app/')).toBe('/');
    expect(deepLinkRoute('becutit://app/ban-be')).toBe('/ban-be');
    expect(deepLinkRoute('becutit://app/cai-dat/quyen-rieng-tu')).toBe('/cai-dat/quyen-rieng-tu');
    expect(deepLinkRoute('becutit://app/duong-dan-la')).toBeNull();
    expect(deepLinkRoute(`becutit://chat/${UUID_1}`)).toBe(`/tin-nhan/${UUID_1}`);
    expect(deepLinkRoute(`becutit://call/${UUID_2}?video=1`)).toBe(`/goi/${UUID_2}?video=1`);
  });
});

describe('createPushConsent & tách riêng đồng ý', () => {
  test('thiếu google-services.json (configured=false) ⇒ unavailable, không xin quyền, không đăng ký token', async () => {
    const request = jest.fn(async () => true);
    const enable = jest.fn(async () => 'granted' as const);
    const controller = createPushConsent({
      enabled: true,
      owner: async () => 'u1',
      native: {
        configured: async () => false,
        read: async () => ({ consentId: '', hasRecord: false, pending: [] }),
        grant: async () => UUID_1,
        revoke: async () => undefined,
        confirm: async () => undefined,
        request,
      },
      permission: async () => 'prompt',
      capability: async () => undefined,
      revoke: async () => undefined,
      transport: {
        enable,
        disable: async () => undefined,
        onUserChange: async () => undefined,
        registering: () => false,
      },
    });

    await controller.enable();
    expect(controller.configured()).toBe(false);
    expect(controller.active()).toBe(false);
    expect(controller.state()).toBe('unavailable');
    expect(request).not.toHaveBeenCalled();
    expect(enable).not.toHaveBeenCalled();
  });

  test('bật/tắt chat push không hủy FCM khi announcement push vẫn đang bật và ngược lại', async () => {
    const unregisterPush = jest.fn(async () => undefined);
    let tokenListener: ((t: string) => void) | undefined;
    const push = {
      registerPush: async () => 'granted' as const,
      onPushToken: (cb: (t: string) => void) => {
        tokenListener = cb;
        return () => {
          if (tokenListener === cb) tokenListener = undefined;
        };
      },
      onPushOpen: () => () => undefined,
      unregisterPush,
      permissionStatus: async () => 'granted' as const,
    };
    const registerPushToken = jest.fn(async () => undefined);
    const revokePushConsent = jest.fn(async () => undefined);
    const setAnnouncementOptIn = jest.fn(async () => undefined);
    const revokeAnnouncementConsent = jest.fn(async () => undefined);
    let annActive = true;
    let socialActive = true;

    const socialSync = createPushSync({
      push,
      rest: async () => ({ registerPushToken, revokePushConsent }),
      appBuild: () => 1,
      locale: () => 'vi',
      navigate: () => undefined,
      canSend: async () => true,
      canUnregister: () => !annActive,
    });
    const annSync = createAnnouncementSync({
      push,
      rest: async () => ({ setAnnouncementOptIn, revokeAnnouncementConsent }),
      appBuild: () => 1,
      locale: () => 'vi',
      canSend: async () => true,
      canUnregister: () => !socialActive,
    });

    await socialSync.enable(UUID_1);
    tokenListener?.('fcm-token-12345678901234567890');
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(registerPushToken).toHaveBeenCalled();

    // Tắt chat khi thông báo hàng loạt vẫn bật ⇒ KHÔNG gọi unregisterPush.
    socialActive = false;
    await socialSync.disable();
    expect(revokePushConsent).toHaveBeenCalledWith(UUID_1);
    expect(unregisterPush).not.toHaveBeenCalled();

    // Tắt thông báo hàng loạt khi chat đã tắt ⇒ mới gọi unregisterPush.
    annActive = false;
    await annSync.enable(UUID_2);
    await annSync.disable();
    expect(revokeAnnouncementConsent).toHaveBeenCalledWith(UUID_2);
    expect(unregisterPush).toHaveBeenCalledTimes(1);
  });

  test('createCallActionHandler kiểm grant, mở đúng route accept=1 và từ chối rồi thu app', async () => {
    const navigate = jest.fn();
    const declineCall = jest.fn(async () => undefined);
    const minimize = jest.fn(async () => undefined);
    const ac = new AbortController();
    const handler = createCallActionHandler({
      grant: id => (id === UUID_1 ? { owner: 'u1', signal: ac.signal, valid: async () => true } : undefined),
      navigate,
      declineCall,
      minimize,
      wait: async () => undefined,
    });

    // Grant sai ⇒ bỏ qua hoàn toàn.
    await handler({ action: 'answer', callId: UUID_2, consentId: 'other', video: true });
    expect(navigate).not.toHaveBeenCalled();

    // Trả lời ⇒ mở màn gọi kèm video=1&accept=1.
    await handler({ action: 'answer', callId: UUID_2, consentId: UUID_1, video: true });
    expect(navigate).toHaveBeenCalledWith(`/goi/${UUID_2}?video=1&accept=1`);

    // Từ chối ⇒ gọi declineCall rồi minimize.
    await handler({ action: 'decline', callId: UUID_2, consentId: UUID_1, video: false });
    expect(declineCall).toHaveBeenCalledWith(UUID_2, ac.signal, 'u1');
    expect(minimize).toHaveBeenCalledTimes(1);
  });
});

describe('googleSignIn', () => {
  const originalOs = Platform.OS;
  const originalMod = (NativeModules as Record<string, unknown>).CuTitGoogleSignIn;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    if (originalMod === undefined) {
      delete (NativeModules as Record<string, unknown>).CuTitGoogleSignIn;
    } else {
      (NativeModules as Record<string, unknown>).CuTitGoogleSignIn = originalMod;
    }
  });

  test('ẩn nút khi thiếu webClientId', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    (NativeModules as Record<string, unknown>).CuTitGoogleSignIn = {
      webClientId: '',
      signIn: jest.fn(),
    };
    expect(isGoogleSignInAvailable()).toBe(false);
    await expect(requestGoogleIdToken('nonce-1')).rejects.toMatchObject({ code: 'unavailable' });
  });

  test('trả ID token và ánh xạ lỗi cancelled/no_account/unavailable/failed khi đã cấu hình', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const signIn = jest.fn();
    (NativeModules as Record<string, unknown>).CuTitGoogleSignIn = {
      webClientId: '12345.apps.googleusercontent.com',
      signIn,
    };
    expect(isGoogleSignInAvailable()).toBe(true);

    signIn.mockResolvedValueOnce('id-token-abc');
    await expect(requestGoogleIdToken('nonce-1')).resolves.toBe('id-token-abc');

    signIn.mockRejectedValueOnce(Object.assign(new Error('cancel'), { code: 'cancelled' }));
    await expect(requestGoogleIdToken('nonce-2')).rejects.toMatchObject({ code: 'cancelled' });

    signIn.mockRejectedValueOnce(Object.assign(new Error('none'), { code: 'no_account' }));
    await expect(requestGoogleIdToken('nonce-3')).rejects.toMatchObject({ code: 'no_account' });

    signIn.mockRejectedValueOnce(Object.assign(new Error('cfg'), { code: 'google_not_configured' }));
    await expect(requestGoogleIdToken('nonce-4')).rejects.toMatchObject({ code: 'unavailable' });

    signIn.mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'weird' }));
    await expect(requestGoogleIdToken('nonce-5')).rejects.toMatchObject({ code: 'failed' });
  });
});
