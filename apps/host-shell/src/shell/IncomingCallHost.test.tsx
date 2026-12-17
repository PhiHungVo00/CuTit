// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { SocialClient } from '@vietlearning/mfe-social';
import IncomingCallHost from './IncomingCallHost';

import { clearCallHint, takeCallHint } from '../native/callHint';

afterEach(() => { cleanup(); clearCallHint(); });

const CALL = '99999999-9999-4999-8999-999999999999';
const invite = (kind: 'voice' | 'video' = 'voice') => ({ t: 'call.invite', callId: CALL, cid: CALL, kind, from: { id: CALL, displayName: 'Lan' } });

function setup(o: { kind?: 'guest' | 'account' | null; ineligible?: string | null; me?: () => Promise<unknown> } = {}) {
  const fns = new Set<(f: unknown) => void>();
  const userCbs = new Set<() => void>();
  let kind = o.kind === undefined ? 'account' : o.kind;
  let ineligible = o.ineligible ?? null;
  const me = vi.fn(o.me ?? (async () => ({ ineligible })));
  const states = new Set<(state:string) => void>();
  const realtime = {
    onState: vi.fn((fn: (state:string) => void) => { states.add(fn);return () => states.delete(fn); }),
    connect: vi.fn(),
    close: vi.fn(),
    send: vi.fn(() => true),
    on: (fn: (f: unknown) => void) => (fns.add(fn), () => void fns.delete(fn))
  };
  const client = { rest: { me, declineCall: vi.fn(async () => undefined) }, realtime } as unknown as SocialClient;
  const auth = {
    info: async () => (kind ? { kind, userId: 'mai' } : null),
    onUserChange: (cb: () => void) => (userCbs.add(cb), () => void userCbs.delete(cb))
  };
  let path = '';
  const Probe = () => {
    const l = useLocation();
    path = l.pathname + l.search;
    return null;
  };
  const ui = render(
    <MemoryRouter>
      <IncomingCallHost client={client} auth={auth} />
      <Probe />
    </MemoryRouter>
  );
  return {
    ...ui,
    me,
    realtime,
    offline: () => act(() => states.forEach(cb => cb('offline'))),
    listenerCount: () => fns.size,
    path: () => path,
    push: (f: unknown) => act(() => fns.forEach((fn) => fn(f))),
    switchUser: (k: 'guest' | 'account' | null, why: string | null = null) => {
      kind = k;
      ineligible = why;
      act(() => userCbs.forEach((cb) => cb()));
    }
  };
}
const dialog = () => screen.queryByRole('alertdialog');
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

describe('cuộc gọi đến khi đang mở app', () => {
  it('đủ điều kiện: nối WebSocket; lời mời video hiện Trả lời/Từ chối, trả lời vào đúng màn kèm loại', async () => {
    const s = setup();
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalled());
    s.push(invite('video'));
    expect(dialog()?.textContent).toMatch(/video/i);
    fireEvent.click(screen.getByRole('button', { name: /^(Trả lời|Answer|Accept)$/ }));
    expect(s.path()).toBe(`/goi/${CALL}?video=1`);
    expect(takeCallHint(CALL, 'mai')).toBe(CALL);
    expect(takeCallHint(CALL, 'mai')).toBeUndefined();
    expect(dialog()).toBeNull();
  });

  it('trả lời rồi đổi chủ phiên trước lúc điều hướng xong: không còn dữ liệu lời mời', async () => {
    const s = setup();
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalled());
    s.push(invite());
    fireEvent.click(screen.getByRole('button', { name: /^(Trả lời|Answer|Accept)$/ }));
    expect(s.path()).toBe(`/goi/${CALL}?video=0`);
    s.switchUser(null);
    expect(takeCallHint(CALL, 'mai')).toBeUndefined();
    await settle();
  });

  it('người gọi hủy: màn đóng', async () => {
    const s = setup();
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalled());
    s.push(invite());
    expect(dialog()).toBeTruthy();
    s.push({ t: 'call.end', callId: CALL, reason: 'hangup' });
    expect(dialog()).toBeNull();
  });

  it.each([
    ['chưa đăng nhập: không hỏi máy chủ (không tự tạo khách)', { kind: null }],
    ['khách', { kind: 'guest' as const }]
  ])('%s ⇒ không gọi me(), không nối', async (_n, o) => {
    const s = setup(o);
    await settle();
    expect(s.me).not.toHaveBeenCalled();
    expect(s.realtime.connect).not.toHaveBeenCalled();
    s.push(invite());
    expect(dialog()).toBeNull();
  });

  it.each(['minor', 'age_unknown', 'no_handle', 'restricted', 'pending_deletion'])('không đủ điều kiện chat (%s) ⇒ không nối, không đổ chuông', async (why) => {
    const s = setup({ ineligible: why });
    await settle();
    expect(s.realtime.connect).not.toHaveBeenCalled();
    s.push(invite());
    expect(dialog()).toBeNull();
  });

  it('vừa hoàn tất cổng điều kiện thì nối; đổi sang người không đủ điều kiện thì đóng và gỡ màn', async () => {
    const s = setup({ kind: 'guest' });
    await settle();
    s.switchUser('account');
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalledTimes(1));
    s.push(invite());
    expect(dialog()).toBeTruthy();
    s.switchUser('account', 'minor');
    expect(dialog()).toBeNull();
    await settle();
    expect(s.realtime.connect).toHaveBeenCalledTimes(1);
  });

  it('đã được trả lời "không đủ điều kiện": quay lại app / có mạng lại không hỏi me() nữa; vừa qua cổng hoặc đổi người thì hỏi lại', async () => {
    const s = setup({ ineligible: 'minor' });
    await settle();
    expect(s.me).toHaveBeenCalledTimes(1);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    act(() => void window.dispatchEvent(new Event('online')));
    await settle();
    expect(s.me).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new Event('becutit:chat-eligible')));
    await settle();
    expect(s.me).toHaveBeenCalledTimes(2);
    s.switchUser('account', null);
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalled());
  });

  it.each(['restricted', 'pending_deletion'])('lý do có thể tự hết (%s): quay lại app thì hỏi lại', async (why) => {
    const s = setup({ ineligible: why });
    await settle();
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(s.me).toHaveBeenCalledTimes(2);
  });

  it('mất mạng lúc hỏi điều kiện: có mạng lại thì thử lại; rời màn thì đóng WebSocket', async () => {
    let n = 0;
    const s = setup({
      me: async () => {
        if (n++ === 0) throw new Error('offline');
        return { ineligible: null };
      }
    });
    await settle();
    expect(s.realtime.connect).not.toHaveBeenCalled();
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalled());
    s.unmount();
    expect(s.realtime.close).toHaveBeenCalled();
  });
});

describe('lời mời khi khởi động nguội', () => {
  it('đã có WebSocket của màn chat: giữ lời mời trong lúc chờ REST, chỉ hiện sau khi đủ điều kiện', async () => {
    let resolve!: (value: unknown) => void;
    const s = setup({ me: () => new Promise((r) => { resolve = r; }) });
    await waitFor(() => expect(s.me).toHaveBeenCalledOnce());
    s.push(invite('video'));
    expect(dialog()).toBeNull();
    await act(async () => resolve({ ineligible: null }));
    expect(dialog()?.textContent).toMatch(/video/i);
    s.push(invite('video'));
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^(Trả lời|Answer|Accept)$/ }));
    s.push(invite('video'));
    expect(dialog()).toBeNull();
    s.unmount();
    expect(s.listenerCount()).toBe(0);
  });

  it('nhận ngay lúc connect trước khi React gắn màn cuộc gọi', async () => {
    const s = setup();
    s.realtime.connect.mockImplementation(() => s.push(invite()));
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalledOnce());
    expect(dialog()).toBeTruthy();
    s.push({ t: 'call.end', callId: CALL, reason: 'hangup' });
    expect(dialog()).toBeNull();
  });

  it.each(['end', 'minor', 'guest', 'expired', 'offline'])('không phát lại lời mời cũ: %s', async (state) => {
    let resolve!: (value: unknown) => void;
    const s = setup({ me: () => new Promise((r) => { resolve = r; }) });
    await waitFor(() => expect(s.me).toHaveBeenCalledOnce());
    s.push(invite());
    if (state === 'end') s.push({ t: 'call.end', callId: CALL, reason: 'hangup' });
    if (state === 'offline') s.offline();
    if (state === 'guest') s.switchUser('guest');
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + (state === 'expired' ? 46000 : 0));
    try {
      await act(async () => resolve({ ineligible: state === 'minor' ? 'minor' : null }));
      expect(dialog()).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });
});

it('kiểm tra cả khi đang đủ điều kiện: đóng cuộc gọi khi Gateway tắt, chỉ nối lại nếu bật', async () => {
  let enabled = true;
  const s = setup({ me: async () => ({ chatAvailable: enabled, ineligible: null }) });
  await waitFor(() => expect(s.realtime.connect).toHaveBeenCalledOnce());
  s.push(invite());
  expect(dialog()).toBeTruthy();
  enabled = false;
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(dialog()).toBeNull());
  expect(s.realtime.close).toHaveBeenCalled();
  fireEvent(window, new Event('online'));
  await settle();
  expect(s.realtime.connect).toHaveBeenCalledOnce();
  enabled = true;
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(s.realtime.connect).toHaveBeenCalledTimes(2));
});

it('gặp lỗi tạm thời rồi thử lại đúng một lần, dừng hẳn sau khi unmount', async () => {
  vi.useFakeTimers();
  try {
    const s = setup({ me: async () => { throw new Error('timeout'); } });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(s.me).toHaveBeenCalledTimes(2);
    fireEvent(window, new Event('online'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(s.me).toHaveBeenCalledTimes(3);
    s.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(s.me).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it('Android Home vẫn báo visible: chỉ kiểm OFF rồi ON khi Activity thực sự hiện', async () => {
  let chatAvailable = true;
  const s = setup({ me: async () => ({ chatAvailable, ineligible: null }) });
  const background = () => document.documentElement.setAttribute('data-app-background', '');
  const resume = () => document.documentElement.removeAttribute('data-app-background');
  const notify = () => fireEvent(document, new Event('becutit:app-visibility'));
  try {
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalledOnce());
    background();
    chatAvailable = false;
    notify();
    fireEvent(window, new Event('online'));
    await settle();
    expect(s.me).toHaveBeenCalledOnce();
    resume();
    notify();
    await waitFor(() => expect(s.realtime.close).toHaveBeenCalled());
    expect(s.realtime.connect).toHaveBeenCalledOnce();
    chatAvailable = true;
    notify();
    await waitFor(() => expect(s.realtime.connect).toHaveBeenCalledTimes(2));
  } finally {
    resume();
  }
});
