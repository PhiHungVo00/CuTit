import { describe, expect, it, vi } from 'vitest';
import { createPushConsent } from './pushConsent';

function setup(enabled = true) {
  let owner: string | null = 'lan';
  let active: [string, string] | null = null;
  const pending = new Map<string, string>();
  let system: 'granted' | 'denied' | 'prompt' = 'granted';
  const native = {
    configured: vi.fn(async () => true),
    read: vi.fn(async (acct: string) => ({
      consentId: acct === active?.[0] && system === 'granted' ? active[1] : '',
      hasRecord: !!active,
      pending: [...pending].filter(([, user]) => user === acct).map(([id]) => id)
    })),
    grant: vi.fn(async (acct: string) => {
      active = [acct, crypto.randomUUID()];
      return active[1];
    }),
    revoke: vi.fn(async () => {
      if (active) pending.set(active[1], active[0]);
      active = null;
    }),
    confirm: vi.fn(async (acct: string, id: string) => { if (pending.get(id) === acct) pending.delete(id); }),
    request: vi.fn(async () => { system = 'granted'; return true; })
  };
  const capability = vi.fn(async () => undefined);
  const revoke = vi.fn(async (_id: string) => undefined);
  const transport = {
    enable: vi.fn(async (_id: string) => 'granted' as const),
    registering: vi.fn((_id: string) => false),
    disable: vi.fn(async () => undefined),
    onUserChange: vi.fn(async () => undefined)
  };
  const boot = (flag = enabled) => createPushConsent({
    native, transport, enabled: flag, capability, revoke, owner: async () => owner, permission: async () => system
  });
  return {
    native, transport, pending, revoke, capability, boot, control: boot(),
    owner: (v: string | null) => { owner = v; },
    permission: (v: typeof system) => { system = v; }
  };
}

describe('đồng ý thông báo chat trên thiết bị', () => {
  it('quyền nhắc học đã cấp, vào Tin nhắn hoặc mở lại app không tự đăng ký', async () => {
    const s = setup();
    await s.control.refresh();
    await s.boot().refresh();
    expect(s.native.request).not.toHaveBeenCalled();
    expect(s.native.grant).not.toHaveBeenCalled();
    expect(s.capability).not.toHaveBeenCalled();
    expect(s.transport.enable).not.toHaveBeenCalled();
  });
  it('phải bấm trước; chỉ hiện đang bật sau khi Gateway thật sự xác nhận', async () => {
    const s = setup();
    s.permission('prompt');
    await Promise.all([s.control.enable(), s.control.enable()]);
    expect(s.native.request).toHaveBeenCalledTimes(1);
    expect(s.transport.enable).toHaveBeenCalledTimes(1);
    const id = s.transport.enable.mock.calls[0][0];
    expect(s.control.state()).toBe('connecting');
    s.control.registered('khác');
    expect(s.control.state()).toBe('connecting');
    s.control.registered(id);
    expect(s.control.state()).toBe('on');
    expect(await s.control.canSend(id)).toBe(true);
    const next = s.boot();
    await next.refresh();
    expect(s.transport.enable).toHaveBeenLastCalledWith(id);
    expect(s.native.request).toHaveBeenCalledTimes(1);
  });
  it('xác nhận không mất sau khi lỗi mạng tạm thời hết, không đăng ký trùng', async () => {
    const s = setup();
    await s.control.enable();
    s.control.registered(s.transport.enable.mock.calls[0][0]);
    s.capability.mockRejectedValueOnce(new Error('offline'));
    await s.control.refresh();
    expect(s.control.state()).toBe('unavailable');
    await s.control.refresh();
    expect(s.control.state()).toBe('on');
    expect(s.transport.enable).toHaveBeenCalledTimes(1);
  });
  it('giữ hàng đợi khi DELETE thành công nhưng POST cũ còn chờ, xóa sau khi mạng phục hồi', async () => {
    const s = setup();
    await s.control.enable();
    s.transport.registering.mockReturnValue(true);
    await s.control.disable();
    expect(s.pending.size).toBe(1);
    s.transport.registering.mockReturnValue(false);
    await s.control.refresh();
    await vi.waitFor(() => expect(s.pending.size).toBe(0));
    expect(s.revoke).toHaveBeenCalledTimes(2);
  });
  it('tắt ngoại tuyến chặn ngay; mở lại app chỉ thử xóa bằng tài khoản đã bật', async () => {
    const s = setup();
    await s.control.enable();
    const id = s.transport.enable.mock.calls[0][0];
    s.revoke.mockRejectedValueOnce(new Error('offline'));
    const stop = s.control.disable();
    expect(s.control.active()).toBe(false);
    await stop;
    expect(await s.control.canSend(id)).toBe(false);
    s.control.registered(id);
    expect(s.control.state()).toBe('pending');
    s.owner('mai');
    await s.boot().refresh();
    expect(s.revoke).toHaveBeenCalledTimes(1);
    s.owner('lan');
    await s.boot().refresh();
    await vi.waitFor(() => expect(s.pending.size).toBe(0));
    expect(s.revoke).toHaveBeenLastCalledWith(id);
    expect(s.transport.enable).toHaveBeenCalledTimes(1);
  });
  it('thu quyền Android, cấp lại vì nhắc học không khôi phục push', async () => {
    const s = setup();
    await s.control.enable();
    s.permission('denied');
    await s.control.refresh();
    expect(s.control.active()).toBe(false);
    s.permission('granted');
    await s.control.refresh();
    expect(s.transport.enable).toHaveBeenCalledTimes(1);
  });
  it.each(['signed-in', 'signed-out', 'remote-deleted', 'merged', 'recovered'])('không chuyển đồng ý khi đổi tài khoản: %s', async reason => {
    const s = setup();
    await s.control.enable();
    const id = s.transport.enable.mock.calls[0][0];
    s.owner('mai');
    expect(await s.control.canSend(id)).toBe(false);
    await s.control.onUserChange(reason);
    await s.control.refresh();
    expect(s.control.active()).toBe(false);
    expect(s.transport.enable).toHaveBeenCalledTimes(1);
  });
  it('bản tắt chat, khách và máy thiếu cấu hình không xin quyền', async () => {
    for (const mode of ['off', 'guest', 'firebase', 'gateway']) {
      const s = setup(mode !== 'off');
      if (mode === 'guest') s.owner(null);
      if (mode === 'firebase') s.native.configured.mockResolvedValue(false);
      if (mode === 'gateway') s.capability.mockRejectedValue({ status: 503 });
      s.permission('prompt');
      await s.control.enable();
      expect(s.transport.enable).not.toHaveBeenCalled();
      expect(s.native.request).not.toHaveBeenCalled();
    }
  });
  it('máy chủ OFF hoặc không đủ điều kiện khi mở lại: thu quyết định cũ, không tự bật lại', async () => {
    for (const status of [403, 404, 503]) {
      const s = setup();
      await s.control.enable();
      s.capability.mockRejectedValueOnce({ status });
      await s.boot().refresh();
      await s.boot().refresh();
      expect(s.native.revoke).toHaveBeenCalled();
      expect(s.transport.enable).toHaveBeenCalledTimes(1);
    }
  });
  it('tắt trong lúc đợi quyền: không ghi quyết định cũ sau khi đóng hộp thoại', async () => {
    const s = setup();
    s.permission('prompt');
    let finish!: (yes: boolean) => void;
    s.native.request.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const call = s.control.enable();
    await vi.waitFor(() => expect(s.native.request).toHaveBeenCalled());
    await s.control.disable();
    finish(true);
    await call;
    expect(s.native.grant).not.toHaveBeenCalled();
    expect(s.transport.enable).not.toHaveBeenCalled();
  });
});
