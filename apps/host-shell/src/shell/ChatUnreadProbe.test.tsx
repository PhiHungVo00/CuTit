// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatUnreadProbe from './ChatUnreadProbe';

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  blockedReason: vi.fn(),
  onUserChange: vi.fn(),
  me: vi.fn(),
  listConversations: vi.fn()
}));

vi.mock('@vietlearning/api-client/session', () => ({ AUTH_STORAGE_KEY: 'becutit.auth', getAuthSession: () => mocks }));
vi.mock('../social/client', () => ({ getSocialClient: () => ({ rest: mocks }) }));

const unread = vi.fn();
const onUnread = (e: Event) => unread((e as CustomEvent<number>).detail);
const account = (userId: string) => ({ kind: 'account', userId });

describe('ChatUnreadProbe: chỉ hiển thị chấm của tài khoản đang mở Bạn bè', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.info.mockResolvedValue(account('a'));
    mocks.blockedReason.mockReturnValue(null);
    mocks.onUserChange.mockReturnValue(() => undefined);
    mocks.me.mockResolvedValue({ chatAvailable: true });
    mocks.listConversations.mockResolvedValue({ conversations: [{ unread: 2 }, { unread: 1 }] });
    window.addEventListener('becutit:chat-unread', onUnread);
  });
  afterEach(() => {
    cleanup();
    window.removeEventListener('becutit:chat-unread', onUnread);
  });

  it('không đọc hộp thư khi Gateway báo tắt hoặc tài khoản chưa đủ điều kiện', async () => {
    mocks.me.mockResolvedValue({ chatAvailable: false });
    render(<ChatUnreadProbe />);
    await waitFor(() => expect(mocks.me).toHaveBeenCalled());
    expect(mocks.listConversations).not.toHaveBeenCalled();
    expect(unread.mock.calls).toEqual([[0]]);
  });

  it('Gateway cũ không có trường khả dụng vẫn đếm hộp thư đã xác thực', async () => {
    mocks.me.mockResolvedValue({});
    render(<ChatUnreadProbe />);
    await waitFor(() => expect(unread.mock.calls).toEqual([[0], [3]]));
  });

  it('không hiện số phiên cũ khi đổi tài khoản trong tab khác lúc đang tải', async () => {
    let settle!: (value: { conversations: { unread: number }[] }) => void;
    mocks.listConversations.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    render(<ChatUnreadProbe />);
    await waitFor(() => expect(mocks.listConversations).toHaveBeenCalledTimes(1));
    mocks.info.mockResolvedValue(account('b'));
    mocks.listConversations.mockResolvedValue({ conversations: [{ unread: 1 }] });
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'becutit.auth' })));
    await waitFor(() => expect(unread.mock.calls).toEqual([[0], [0], [1]]));
    await act(async () => settle({ conversations: [{ unread: 9 }] }));
    expect(unread.mock.calls).toEqual([[0], [0], [1]]);
  });

  it('giữ chấm đã xóa khi phiên bị chặn hoặc quay sang màn khác lúc đang tải', async () => {
    let settle!: (value: { conversations: { unread: number }[] }) => void;
    const detach = vi.fn();
    mocks.onUserChange.mockReturnValue(detach);
    mocks.listConversations.mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    const view = render(<ChatUnreadProbe />);
    await waitFor(() => expect(mocks.listConversations).toHaveBeenCalledTimes(1));
    mocks.blockedReason.mockReturnValue('signed_out');
    view.unmount();
    expect(detach).toHaveBeenCalled();
    await act(async () => settle({ conversations: [{ unread: 9 }] }));
    expect(unread.mock.calls).toEqual([[0]]);
  });
});
