import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetJoinedCall, leaveOrphanCall, rememberJoinedCall, setActiveCall } from './activeCall';

/**
 * Lỗi #8 thử điện thoại thật: app bị tắt/mất mạng giữa cuộc gọi thì không gửi được `leave`, mở lại app vẫn bị
 * "Bạn đang trong một cuộc gọi khác". Máy nhớ cuộc gọi đang ở trong; lần mở sau thấy cuộc đó không còn ai giữ
 * (khóa Web Lock trống, không có cuộc nào đang chạy trong trang) thì tự rời.
 */

type Req = (name: string, opts: { ifAvailable?: boolean }, cb: (lock: object | null) => unknown) => Promise<unknown>;
function fakeLocks() {
  const held = new Set<string>();
  const request = vi.fn(async (name: string, a: unknown, b?: unknown) => {
    const opts = (typeof a === 'function' ? {} : a) as { ifAvailable?: boolean };
    const cb = (typeof a === 'function' ? a : b) as (lock: object | null) => unknown;
    if (held.has(name)) {
      if (opts.ifAvailable) return cb(null);
      throw new Error('test: chờ khóa không hỗ trợ');
    }
    held.add(name);
    try {
      return await cb({ name });
    } finally {
      held.delete(name);
    }
  });
  return { held, request: request as unknown as Req };
}

describe('cuộc gọi mồ côi', () => {
  let locks: ReturnType<typeof fakeLocks>;
  beforeEach(() => {
    localStorage.clear();
    locks = fakeLocks();
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  });
  afterEach(() => {
    forgetJoinedCall('c1');
    setActiveCall(null);
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  });

  it('mở lại app: cuộc đã nhớ mà không ai giữ khóa → rời ở máy chủ rồi quên', async () => {
    localStorage.setItem('cutit.call.joined', 'c1'); // lần chạy trước bị tắt giữa cuộc gọi
    const leave = vi.fn(async () => undefined);
    await leaveOrphanCall(leave);
    expect(leave).toHaveBeenCalledWith('c1');
    expect(localStorage.getItem('cutit.call.joined')).toBeNull();
  });

  it('cuộc đang chạy trong trang này thì không rời', async () => {
    rememberJoinedCall('c1');
    setActiveCall('c1');
    const leave = vi.fn(async () => undefined);
    await leaveOrphanCall(leave);
    expect(leave).not.toHaveBeenCalled();
    expect(localStorage.getItem('cutit.call.joined')).toBe('c1');
  });

  it('tab khác đang giữ khóa cuộc gọi thì không rời (không ngắt cuộc của tab khác)', async () => {
    localStorage.setItem('cutit.call.joined', 'c1');
    locks.held.add('cutit-call');
    const leave = vi.fn(async () => undefined);
    await leaveOrphanCall(leave);
    expect(leave).not.toHaveBeenCalled();
  });

  it('máy không có Web Locks thì không đoán, để máy chủ tự dọn', async () => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
    localStorage.setItem('cutit.call.joined', 'c1');
    const leave = vi.fn(async () => undefined);
    await leaveOrphanCall(leave);
    expect(leave).not.toHaveBeenCalled();
  });

  it('cuộc đã kết thúc / không còn trong cuộc thì quên, không lặp mãi', async () => {
    for (const code of ['call_not_found', 'not_a_member']) {
      localStorage.setItem('cutit.call.joined', 'c1');
      await leaveOrphanCall(async () => {
        throw Object.assign(new Error(code), { code });
      });
      expect(localStorage.getItem('cutit.call.joined')).toBeNull();
    }
  });

  it('rời lỗi mạng/máy chủ thì giữ bản ghi để lần mở sau rời tiếp (đang online thì Gateway không tự dọn)', async () => {
    localStorage.setItem('cutit.call.joined', 'c1');
    await leaveOrphanCall(async () => {
      throw Object.assign(new Error('offline'), { kind: 'offline' });
    });
    expect(localStorage.getItem('cutit.call.joined')).toBe('c1');
  });

  it('gác máy bình thường thì quên cuộc đã nhớ', () => {
    rememberJoinedCall('c1');
    expect(localStorage.getItem('cutit.call.joined')).toBe('c1');
    forgetJoinedCall('c1');
    expect(localStorage.getItem('cutit.call.joined')).toBeNull();
  });

  it('khóa cấp chậm (trình duyệt thật): chỉ ghi nhớ cuộc SAU khi có khóa, tab khác dọn lúc đó không rời nhầm', async () => {
    let grant!: () => void;
    const slow = {
      request: vi.fn((_n: string, a: unknown, b?: unknown) => {
        const cb = (typeof a === 'function' ? a : b) as (l: object) => unknown;
        return new Promise((res) => (grant = () => res(cb({}))));
      })
    };
    Object.defineProperty(navigator, 'locks', { value: slow, configurable: true });
    rememberJoinedCall('c1');
    expect(localStorage.getItem('cutit.call.joined')).toBeNull(); // chưa có khóa thì chưa ghi
    const leave = vi.fn(async () => undefined);
    await leaveOrphanCall(leave);
    expect(leave).not.toHaveBeenCalled();
    grant();
    await Promise.resolve();
    expect(localStorage.getItem('cutit.call.joined')).toBe('c1');
  });

  it('lượt vào cuộc cũ bị bỏ dở không nhả khóa của cuộc mới', async () => {
    rememberJoinedCall('c2');
    forgetJoinedCall('c1'); // lượt cũ bị hủy
    expect(locks.held.has('cutit-call')).toBe(true);
    forgetJoinedCall('c2');
    await Promise.resolve();
    expect(locks.held.has('cutit-call')).toBe(false);
  });
});
