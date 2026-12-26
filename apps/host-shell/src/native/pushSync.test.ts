import { describe, expect, it, vi } from 'vitest';
import { bannerTarget, createAnnouncementSync, createCallActionHandler, createDeclineCall, createPushSync, deepLinkPath, pushOpenPath } from './pushSync';

const CID = '3f2c1b7e-5d4a-4f0e-9a1b-2c3d4e5f6a7b';
const CALL = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TOKEN = 'T'.repeat(30);

function setup(opts: { perm?: 'granted' | 'denied' | 'unsupported'; restFails?: boolean; stored?: 'granted' | 'denied' | 'prompt' | 'unsupported' } = {}) {
  let tokenCb: ((t: string) => void) | undefined;
  let openCb: ((o: { type: string; cid?: string; callId?: string; callKind?: string }) => void) | undefined;
  let token: string | undefined;
  const push = {
    registerPush: vi.fn(async () => opts.perm ?? 'granted'),
    onPushToken: vi.fn((cb: (t: string) => void) => ((tokenCb = cb), () => void (tokenCb = undefined))),
    onPushOpen: vi.fn((cb: never) => ((openCb = cb), () => void (openCb = undefined))),
    pushPermission: vi.fn(async () => opts.stored ?? 'granted'),
    unregisterPush: vi.fn(async () => token),
    getPushToken: vi.fn(() => token)
  };
  const rest = {
    registerPushToken: vi.fn(async () => {
      if (opts.restFails) throw new Error('net');
    }),
    revokePushConsent: vi.fn(async () => {
      if (opts.restFails) throw new Error('net');
    })
  };
  const navigate = vi.fn();
  const sync = createPushSync({ push: push as never, rest: async () => rest, canSend: async () => true, appBuild: () => 1004002, locale: () => 'vi', navigate });
  return {
    sync, push, rest, navigate,
    fireToken: (t: string) => ((token = t), tokenCb?.(t)),
    fireOpen: (o: { type: string; cid?: string; callId?: string; callKind?: string }) => openCb?.(o),
    hasTokenCb: () => Boolean(tokenCb)
  };
}

describe('pushOpenPath', () => {
  it('map thông báo → route của Host', () => {
    expect(pushOpenPath({ type: 'msg', cid: CID })).toBe(`/tin-nhan/${CID}`);
    expect(pushOpenPath({ type: 'call', callId: CALL })).toBe(`/goi/${CALL}`);
    expect(pushOpenPath({ type: 'friend' })).toBe('/ban-be');
    expect(pushOpenPath({ type: 'msg' })).toBeNull();
    expect(pushOpenPath({ type: 'call' })).toBeNull();
  });
});

describe('createPushSync', () => {
  it('quyền bị từ chối ⇒ "denied", không gửi token nào lên server, gỡ người nghe token', async () => {
    const s = setup({ perm: 'denied' });
    expect(await s.sync.enable(CID)).toBe('denied');
    expect(s.rest.registerPushToken).not.toHaveBeenCalled();
    expect(s.hasTokenCb()).toBe(false);
  });

  it('web ⇒ "unsupported", không gọi API', async () => {
    const s = setup({ perm: 'unsupported' });
    expect(await s.sync.enable(CID)).toBe('unsupported');
    expect(s.rest.registerPushToken).not.toHaveBeenCalled();
  });

  it('token đến ⇒ POST đúng thân (platform, appBuild, locale); cùng token không gửi lại; token đổi ⇒ gửi lại', async () => {
    const s = setup();
    expect(await s.sync.enable(CID)).toBe('granted');
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    expect(s.rest.registerPushToken).toHaveBeenCalledWith({ optIn: true, consentId: CID, token: TOKEN, platform: 'android', appBuild: 1004002, locale: 'vi', callActions: true });
    s.fireToken(TOKEN);
    s.fireToken('U'.repeat(30));
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(2));
    expect(s.rest.registerPushToken).toHaveBeenLastCalledWith(expect.objectContaining({ token: 'U'.repeat(30) }));
  });

  it('Gateway lỗi khi đăng ký token ⇒ không ném; token kế tiếp (hoặc lần sau) thử lại', async () => {
    const s = setup({ restFails: true });
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    s.fireToken(TOKEN); // chưa gửi thành công ⇒ thử lại
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(2));
  });

  it('enable() gọi đồng thời không đăng ký hai lần', async () => {
    const s = setup();
    await Promise.all([s.sync.enable(CID), s.sync.enable(CID)]);
    expect(s.push.registerPush).toHaveBeenCalledTimes(1);
    expect(s.push.onPushToken).toHaveBeenCalledTimes(1);
  });

  it('đăng xuất ⇒ DELETE token ở server rồi mới hủy ở FCM', async () => {
    const s = setup();
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalled());
    await s.sync.disable();
    expect(s.rest.revokePushConsent).toHaveBeenCalledWith(CID);
    expect(s.push.unregisterPush).toHaveBeenCalledTimes(1);
    expect(s.rest.revokePushConsent.mock.invocationCallOrder[0]).toBeLessThan(s.push.unregisterPush.mock.invocationCallOrder[0]);
    expect(s.hasTokenCb()).toBe(false);
  });

  it('đăng xuất khi mất mạng ⇒ không ném, vẫn hủy ở FCM', async () => {
    const s = setup({ restFails: true });
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await expect(s.sync.disable()).resolves.toBeUndefined();
    expect(s.push.unregisterPush).toHaveBeenCalled();
  });

  it('đăng xuất trước khi có quyết định ⇒ không gọi DELETE', async () => {
    const s = setup();
    await s.sync.disable();
    expect(s.rest.revokePushConsent).not.toHaveBeenCalled();
  });

  it('chạm thông báo ⇒ điều hướng đúng; dữ liệu thiếu id ⇒ không điều hướng', () => {
    const s = setup();
    s.sync.listenOpen();
    s.sync.listenOpen();
    expect(s.push.onPushOpen).toHaveBeenCalledTimes(1);
    s.fireOpen({ type: 'msg', cid: CID });
    expect(s.navigate).toHaveBeenCalledWith(`/tin-nhan/${CID}`);
    s.fireOpen({ type: 'call', callId: CALL });
    expect(s.navigate).toHaveBeenLastCalledWith(`/goi/${CALL}`);
    s.fireOpen({ type: 'call', callId: CALL, callKind: 'video' });
    expect(s.navigate).toHaveBeenLastCalledWith(`/goi/${CALL}?video=1`);
    s.fireOpen({ type: 'call', callId: CALL, callKind: 'voice' });
    expect(s.navigate).toHaveBeenLastCalledWith(`/goi/${CALL}`);
    // đang ở đúng màn gọi video thì không hiện biểu ngữ
    expect(bannerTarget({ type: 'call', callId: CALL, callKind: 'video' }, `/goi/${CALL}`)).toBeNull();
    s.navigate.mockClear();
    s.fireOpen({ type: 'msg' });
    expect(s.navigate).not.toHaveBeenCalled();
  });
});

describe('deepLinkPath (becutit://…)', () => {
  it('chat / call / mời → route; sai dạng → null', () => {
    expect(deepLinkPath(`becutit://chat/${CID}`)).toBe(`/tin-nhan/${CID}`);
    expect(deepLinkPath(`becutit://call/${CALL}`)).toBe(`/goi/${CALL}`);
    expect(deepLinkPath('becutit://moi/ABC123')).toBe('/moi/ABC123');
    expect(deepLinkPath('becutit://moi/ABCD-EFGH')).toBe('/moi/ABCD-EFGH');
    expect(deepLinkPath('becutit://moi/-')).toBeNull();
    expect(deepLinkPath('becutit://chat/not-a-uuid')).toBeNull();
    expect(deepLinkPath('becutit://chat/..%2F..%2Fx')).toBeNull();
    expect(deepLinkPath(`becutit://call/${CALL}/extra`)).toBeNull();
    expect(deepLinkPath('becutit://moi/a/b')).toBeNull();
    expect(deepLinkPath('https://evil.test/chat/' + CID)).toBeNull();
    expect(deepLinkPath('javascript:alert(1)')).toBeNull();
    expect(deepLinkPath('')).toBeNull();
  });

  it('cuộc gọi video: giữ loại cuộc gọi (?kind=video hoặc ?video=1); giá trị khác ⇒ gọi thoại', () => {
    expect(deepLinkPath(`becutit://call/${CALL}?kind=video`)).toBe(`/goi/${CALL}?video=1`);
    expect(deepLinkPath(`becutit://call/${CALL}?video=1`)).toBe(`/goi/${CALL}?video=1`);
    expect(deepLinkPath(`becutit://call/${CALL}?kind=voice`)).toBe(`/goi/${CALL}`);
    expect(deepLinkPath(`becutit://call/${CALL}?kind=%22x`)).toBe(`/goi/${CALL}`);
    expect(deepLinkPath(`becutit://chat/${CID}?kind=video`)).toBe(`/tin-nhan/${CID}`);
  });
});

describe('đổi tài khoản / phiên kết thúc từ xa (review kien-truc)', () => {
  it('A đăng xuất rồi B đăng nhập: dù quyền Android đã cấp, B vẫn phải chủ động bật', async () => {
    const s = setup();
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    await s.sync.disable();
    s.push.registerPush.mockClear();
    for (const reason of ['signed-in', 'merged', 'recovered'] as const) {
      await s.sync.onUserChange(reason);
      await s.sync.disable();
    }
    expect(s.push.registerPush).not.toHaveBeenCalled();
  });

  it('đăng nhập khi chưa cấp quyền ⇒ KHÔNG tự xin quyền; khách mới ("guest") không kích hoạt', async () => {
    const s = setup({ stored: 'prompt' });
    await s.sync.onUserChange('signed-in');
    expect(s.push.registerPush).not.toHaveBeenCalled();
    const g = setup();
    await g.sync.onUserChange('guest');
    expect(g.push.registerPush).not.toHaveBeenCalled();
  });

  it('đổi mật khẩu (Gateway xóa mọi push token) ⇒ gửi lại token của máy này dù đã gửi trước đó', async () => {
    const s = setup();
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    await s.sync.onUserChange('password-changed');
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(2));
    expect(s.push.unregisterPush).not.toHaveBeenCalled();
  });

  it('phiên bị kết thúc từ xa (merged-elsewhere / remote-deleted / signed-out) ⇒ hủy token ở FCM, không ném dù không còn phiên', async () => {
    for (const reason of ['merged-elsewhere', 'remote-deleted', 'signed-out'] as const) {
      const s = setup({ restFails: true });
      await s.sync.enable(CID);
      s.fireToken(TOKEN);
      await expect(s.sync.onUserChange(reason)).resolves.toBeUndefined();
      expect(s.push.unregisterPush).toHaveBeenCalledTimes(1);
    }
  });
});

describe('đăng ký lại token khi lần đầu bị từ chối (chưa khai tuổi/handle — Codex #80)', () => {
  it('POST lỗi ⇒ thử lại theo lịch lùi dần, dừng khi thành công; không thử lại khi đã đăng xuất', async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      let fail = 2;
      s.rest.registerPushToken.mockImplementation(async () => {
        if (fail-- > 0) throw new Error('403');
      });
      await s.sync.enable(CID);
      s.fireToken(TOKEN);
      await vi.advanceTimersByTimeAsync(0);
      expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(s.rest.registerPushToken).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(70_000);
      expect(s.rest.registerPushToken).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(s.rest.registerPushToken).toHaveBeenCalledTimes(3); // thành công ⇒ hết thử lại
    } finally {
      vi.useRealTimers();
    }
  });

  it('thử lại có trần số lần và bị hủy khi disable()', async () => {
    vi.useFakeTimers();
    try {
      const s = setup({ restFails: true });
      await s.sync.enable(CID);
      s.fireToken(TOKEN);
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      const n = s.rest.registerPushToken.mock.calls.length;
      expect(n).toBeGreaterThan(1);
      expect(n).toBeLessThanOrEqual(5);
      const s2 = setup({ restFails: true });
      await s2.sync.enable(CID);
      s2.fireToken(TOKEN);
      await vi.advanceTimersByTimeAsync(0);
      await s2.sync.disable();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(s2.rest.registerPushToken).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('đủ điều kiện chat (sự kiện từ Gate)', () => {
  it('đủ điều kiện + quyền nhắc học KHÔNG tự đăng ký', async () => {
    const s = setup();
    await s.sync.onEligible();
    expect(s.push.registerPush).not.toHaveBeenCalled();
  });
  it('vừa đủ điều kiện nhưng chưa cấp quyền ⇒ không tự xin quyền', async () => {
    const s = setup({ stored: 'prompt' });
    await s.sync.onEligible();
    expect(s.push.registerPush).not.toHaveBeenCalled();
  });
});

describe('POST đang chờ lúc đăng xuất (Codex #80)', () => {
  it('disable() vô hiệu hóa lần gửi đang chạy: POST sau đó lỗi cũng KHÔNG đặt timer thử lại / không gửi lại', async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      let reject!: (e: Error) => void;
      s.rest.registerPushToken.mockImplementationOnce(() => new Promise((_, r) => (reject = r)));
      await s.sync.enable(CID);
      s.fireToken(TOKEN);
      await vi.advanceTimersByTimeAsync(0);
      expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1);
      await s.sync.disable();
      reject(new Error('net'));
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('POST đang chờ thành công SAU disable() ⇒ không coi là đã gửi (token đã hủy)', async () => {
    const s = setup();
    let ok!: () => void;
    s.rest.registerPushToken.mockImplementationOnce(() => new Promise<void>((r) => (ok = r)));
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    await s.sync.disable();
    expect(s.sync.registering(CID)).toBe(true);
    expect(s.rest.revokePushConsent).toHaveBeenCalledTimes(1);
    ok();
    await vi.waitFor(() => expect(s.rest.revokePushConsent).toHaveBeenCalledTimes(2));
    expect(s.sync.registering(CID)).toBe(false);
    // đăng ký lại cùng token (đăng nhập người khác) phải gửi lại, không bị chặn bởi "sent" cũ
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(2));
  });
});

describe('đổi tài khoản trực tiếp (không đăng xuất) — Codex #80', () => {
  it('A đã gửi token, B đăng nhập thẳng: FCM trả CÙNG token ⇒ vẫn POST lại để Gateway chuyển chủ', async () => {
    const s = setup();
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    s.push.registerPush.mockImplementation(async () => {
      s.fireToken(TOKEN); // register() phát lại cùng token
      return 'granted';
    });
    await s.sync.onUserChange('signed-in');
    expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1);
    await s.sync.enable(CALL); // B đã chủ động bật
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(2));
  });
});

describe('biểu ngữ khi app ở nền trước', () => {
  it('đích bấm vào = route của thông báo; đang xem đúng cuộc trò chuyện đó ⇒ không hiện', () => {
    expect(bannerTarget({ type: 'msg', cid: CID }, '/ho-so')).toBe(`/tin-nhan/${CID}`);
    expect(bannerTarget({ type: 'msg', cid: CID }, `/tin-nhan/${CID}`)).toBeNull();
    expect(bannerTarget({ type: 'call', callId: CALL }, '/')).toBe(`/goi/${CALL}`);
    expect(bannerTarget({ type: 'call', callId: CALL }, `/goi/${CALL}`)).toBeNull();
    expect(bannerTarget({ type: 'friend' }, '/')).toBe('/ban-be');
  });
});

describe('disable() chậm bị phiên mới thay thế (Codex #80)', () => {
  it('DELETE còn treo, người dùng đăng nhập lại ⇒ khi DELETE xong, KHÔNG hủy đăng ký push của phiên mới', async () => {
    const s = setup();
    await s.sync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(s.rest.registerPushToken).toHaveBeenCalledTimes(1));
    let done!: () => void;
    s.rest.revokePushConsent.mockImplementationOnce(() => new Promise<void>((r) => (done = r)));
    const slow = s.sync.disable(); // DELETE treo
    await vi.waitFor(() => expect(done).toBeTypeOf('function'));
    await s.sync.enable(CALL); // phiên mới đã đồng ý riêng
    done();
    await slow;
    expect(s.push.unregisterPush).not.toHaveBeenCalled();
  });
});

const consentId = 'a17ced69-fc02-4423-a1bc-8b97784caac1';
const actionSignal = new AbortController().signal;
const grant = (id: string) => id === consentId ? { owner: 'A', signal: actionSignal, valid: async () => true } : undefined;

describe('createCallActionHandler (nút trên thông báo cuộc gọi, spec 8.4)', () => {
  function make(fail = 0) {
    let left = fail;
    const declineCall = vi.fn(async (_id: string) => {
      if (left-- > 0) throw new Error('net');
    });
    const navigate = vi.fn();
    const minimize = vi.fn(async () => undefined);
    const wait = vi.fn(async (_ms: number) => undefined);
    const handle = createCallActionHandler({ grant, navigate, declineCall, minimize, wait });
    return { handle, navigate, declineCall, minimize, wait };
  }

  it('Trả lời ⇒ mở màn gọi (video theo loại cuộc gọi), không từ chối, không thu app', async () => {
    const m = make();
    await m.handle({ consentId, action: 'answer', callId: CALL, video: false });
    await m.handle({ consentId, action: 'answer', callId: CALL, video: true });
    expect(m.navigate.mock.calls).toEqual([[`/goi/${CALL}`], [`/goi/${CALL}?video=1`]]);
    expect(m.declineCall).not.toHaveBeenCalled();
    expect(m.minimize).not.toHaveBeenCalled();
  });

  it('Từ chối ⇒ gọi decline rồi thu app xuống, không vào màn gọi', async () => {
    const m = make();
    await m.handle({ consentId, action: 'decline', callId: CALL, video: false });
    expect(m.declineCall).toHaveBeenCalledExactlyOnceWith(CALL, actionSignal, 'A');
    expect(m.navigate).not.toHaveBeenCalled();
    expect(m.minimize).toHaveBeenCalledOnce();
  });

  it('đang ở trong app lúc bấm Từ chối ⇒ từ chối nhưng KHÔNG thu app', async () => {
    const m = make();
    await m.handle({ consentId, action: 'decline', callId: CALL, video: false, inApp: true });
    expect(m.declineCall).toHaveBeenCalledOnce();
    expect(m.minimize).not.toHaveBeenCalled();
  });

  it('mạng chưa sẵn lúc mở nguội ⇒ thử lại', async () => {
    const m = make(2);
    await m.handle({ consentId, action: 'decline', callId: CALL, video: false });
    expect(m.declineCall).toHaveBeenCalledTimes(3);
    expect(m.wait).toHaveBeenCalledTimes(2);
  });

  it('hỏng hẳn ⇒ thử tối đa 3 lần rồi vẫn thu app (người gọi nhận "không trả lời" sau 45 giây)', async () => {
    const m = make(99);
    await m.handle({ consentId, action: 'decline', callId: CALL, video: false });
    expect(m.declineCall).toHaveBeenCalledTimes(3);
    expect(m.minimize).toHaveBeenCalledOnce();
  });
});

describe('createDeclineCall (không tự tạo tài khoản khách)', () => {
  it.each([
    ['đã đăng xuất', null],
    ['khách', { kind: 'guest' as const }],
    ['chuyển tài khoản lúc xác minh', { kind: 'account' as const, userId: 'B' }]
  ])('%s ⇒ không gọi mạng, vẫn thu app', async (_name, info) => {
    const send = vi.fn(async () => undefined);
    const minimize = vi.fn(async () => undefined);
    const handle = createCallActionHandler({ grant, navigate: vi.fn(), declineCall: createDeclineCall({ info: async () => info }, send), minimize });
    await handle({ consentId, action: 'decline', callId: CALL, video: false });
    expect(send).not.toHaveBeenCalled();
    expect(minimize).toHaveBeenCalledOnce();
  });

  it('tài khoản thật ⇒ gửi từ chối', async () => {
    const send = vi.fn(async () => undefined);
    await createDeclineCall({ info: async () => ({ kind: 'account' as const, userId: 'A' }) }, send)(CALL, actionSignal, 'A');
    expect(send).toHaveBeenCalledExactlyOnceWith(CALL, actionSignal);
  });
});

describe('announcement push routing & sync', () => {
  it('chỉ nhận đường dẫn nằm trong danh sách cố định', () => {
    expect(pushOpenPath({ type: 'announcement', broadcastId: CID, path: '/luyen-tap-chung' })).toBe('/luyen-tap-chung');
    expect(pushOpenPath({ type: 'announcement', broadcastId: CID, path: '/evil' })).toBeNull();
    expect(deepLinkPath('becutit://app/')).toBe('/');
    expect(deepLinkPath('becutit://app/cai-dat/quyen-rieng-tu')).toBe('/cai-dat/quyen-rieng-tu');
    expect(deepLinkPath('becutit://app/admin')).toBeNull();
  });

  it('bật gửi announcementCapable=true, tắt KHÔNG gọi unregisterPush của chat', async () => {
    const s = setup();
    const rest = {
      setAnnouncementOptIn: vi.fn(async () => undefined),
      revokeAnnouncementConsent: vi.fn(async () => undefined)
    };
    const annSync = createAnnouncementSync({
      push: s.push,
      rest: async () => rest,
      appBuild: () => 1000060,
      locale: () => 'vi',
      canSend: async () => true
    });
    await annSync.enable(CID);
    s.fireToken(TOKEN);
    await vi.waitFor(() => expect(rest.setAnnouncementOptIn).toHaveBeenCalledTimes(1));
    expect(rest.setAnnouncementOptIn).toHaveBeenCalledWith({
      optIn: true,
      consentId: CID,
      token: TOKEN,
      platform: 'android',
      appBuild: 1000060,
      locale: 'vi',
      announcementCapable: true
    });
    await annSync.disable();
    expect(rest.revokeAnnouncementConsent).toHaveBeenCalledWith(CID);
    expect(s.push.unregisterPush).not.toHaveBeenCalled();
  });

  it('tắt push chat khi thông báo hàng loạt đang bật ⇒ KHÔNG gọi unregisterPush; tắt nốt bên còn lại ⇒ mới hủy', async () => {
    let annActive = true;
    let chatActive = false;
    const s = setup();
    const chatSync = createPushSync({
      push: s.push as never,
      rest: async () => s.rest,
      canSend: async () => true,
      canUnregister: () => !annActive,
      appBuild: () => 1004002,
      locale: () => 'vi',
      navigate: s.navigate
    });
    const rest = {
      setAnnouncementOptIn: vi.fn(async () => undefined),
      revokeAnnouncementConsent: vi.fn(async () => undefined)
    };
    const annSync = createAnnouncementSync({
      push: s.push,
      rest: async () => rest,
      appBuild: () => 1000060,
      locale: () => 'vi',
      canSend: async () => true,
      canUnregister: () => !chatActive
    });

    await chatSync.enable(CID);
    chatActive = true;
    await annSync.enable(CALL);
    await chatSync.disable();
    chatActive = false;
    expect(s.push.unregisterPush).not.toHaveBeenCalled();

    await annSync.disable();
    annActive = false;
    expect(s.push.unregisterPush).toHaveBeenCalledTimes(1);
  });
});
