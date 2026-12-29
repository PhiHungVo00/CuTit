import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { FRIENDS_CHANGED_EVENT, FriendDiscovery, friendsChanged, SuggestMeSwitch } from './Discovery';
import { eligibleMe, fakeClient, ids } from '../test/fakeClient';
import type { SocialRest } from '../client/types';

const person = (n: number, over = {}) => ({ id: String(n).padStart(32, '0'), displayName: `Người ${n}`, mutualFriends: 2, sharedGroup: null, ...over });
const request = (id: string, displayName: string) => ({ id, from: { displayName }, createdAt: '2026-12-29T09:00:00.000Z' });
const show = (over: Partial<SocialRest> = {}, only?: 'requests' | 'suggestions') => render(<FriendDiscovery client={fakeClient({ me: async () => eligibleMe as never, ...over }).client} only={only} />);
const row = (name: string) => within(screen.getByRole('heading', { name }).closest('li')!);

afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

describe('Gợi ý kết bạn', () => {
  it('nêu lý do, mời bằng một lần bấm, chạm hai lần chỉ gửi một', async () => {
    const inviteSuggestion = vi.fn(async () => ({ status: 'pending' as const }));
    show({
      inviteSuggestion,
      listFriendSuggestions: async () => ({ suggestions: [person(1, { sharedGroup: 'Nhóm sáu thanh' }), person(2, { mutualFriends: 1 }), person(3, { mutualFriends: 0, sharedGroup: 'Lớp tối' })] })
    });
    expect(await screen.findByText('2 bạn chung · Cùng nhóm Nhóm sáu thanh')).toBeTruthy();
    expect(screen.getByText('1 bạn chung')).toBeTruthy();
    expect(screen.getByText('Cùng nhóm Lớp tối')).toBeTruthy();
    const button = row('Người 1').getByRole('button', { name: 'Mời' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect((await row('Người 1').findByRole('status')).textContent).toBe('Đã gửi lời mời');
    expect(inviteSuggestion).toHaveBeenCalledTimes(1);
    expect(inviteSuggestion).toHaveBeenCalledWith(person(1).id);
    expect(row('Người 2').getByRole('button', { name: 'Mời' })).toBeTruthy();
  });

  it('bên kia cũng đang mời ⇒ thành bạn ngay và báo tab Bạn bè tải lại', async () => {
    const changed = vi.fn();
    window.addEventListener(FRIENDS_CHANGED_EVENT, changed);
    show({ inviteSuggestion: async () => ({ status: 'accepted' }), listFriendSuggestions: async () => ({ suggestions: [person(1)] }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Mời' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đã là bạn');
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(FRIENDS_CHANGED_EVENT, changed);
  });

  it('bỏ gợi ý thì hàng biến mất; gợi ý đã hết hạn thì bỏ hàng và nói ngắn', async () => {
    const dismissSuggestion = vi.fn(async () => undefined);
    show({
      dismissSuggestion,
      inviteSuggestion: async () => Promise.reject({ status: 404, code: 'suggestion_gone' }),
      listFriendSuggestions: async () => ({ suggestions: [person(1), person(2)] })
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ gợi ý Người 1' }));
    await waitFor(() => expect(screen.queryByText('Người 1')).toBeNull());
    expect(dismissSuggestion).toHaveBeenCalledWith(person(1).id);
    fireEvent.click(screen.getByRole('button', { name: 'Mời' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Mục này không còn nữa.');
    expect(screen.queryByText('Người 2')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Gợi ý cho bạn' })).toBeNull();
  });

  it('hết lượt mời trong ngày ⇒ câu riêng, nút bấm lại được', async () => {
    show({ inviteSuggestion: async () => Promise.reject({ status: 429, code: 'request_limit' }), listFriendSuggestions: async () => ({ suggestions: [person(1)] }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Mời' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ngày mai');
    expect(screen.getByRole('button', { name: 'Mời' })).toHaveProperty('disabled', false);
  });

  it('hiện ba người trước, bấm Xem thêm mới ra hết', async () => {
    show({ listFriendSuggestions: async () => ({ suggestions: [1, 2, 3, 4, 5].map((n) => person(n)) }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Xem thêm (2)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });
});

describe('Lời mời đến', () => {
  it('Chấp nhận / Từ chối ngay tại hàng', async () => {
    const respond = vi.fn(async () => undefined);
    const changed = vi.fn();
    window.addEventListener(FRIENDS_CHANGED_EVENT, changed);
    show({ respondFriendRequest: respond, listFriendRequests: async () => ({ requests: [request(ids.c1, 'Minh'), request(ids.c2, 'Lan')] }) });
    await screen.findByRole('heading', { name: 'Minh' });
    fireEvent.click(row('Minh').getByRole('button', { name: 'Chấp nhận' }));
    expect((await row('Minh').findByRole('status')).textContent).toBe('Đã là bạn');
    expect(respond).toHaveBeenCalledWith(ids.c1, true);
    expect(changed).toHaveBeenCalledTimes(1);
    fireEvent.click(row('Lan').getByRole('button', { name: 'Từ chối' }));
    await waitFor(() => expect(screen.queryByText('Lan')).toBeNull());
    expect(respond).toHaveBeenCalledWith(ids.c2, false);
    window.removeEventListener(FRIENDS_CHANGED_EVENT, changed);
  });

  it('không có lời mời ⇒ nói rõ ở màn Thêm bạn; kết bạn ở chỗ khác trên màn ⇒ tải lại', async () => {
    const list = vi.fn().mockResolvedValueOnce({ requests: [request(ids.c1, 'Minh')] }).mockResolvedValue({ requests: [] });
    show({ listFriendRequests: list });
    await screen.findByRole('heading', { name: 'Minh' });
    friendsChanged('find');
    expect(await screen.findByText('Chưa có lời mời nào.')).toBeTruthy();
    expect(screen.queryByText('Minh')).toBeNull();
  });

  it('lỗi tải ⇒ Thử lại; trên tab Bạn bè thì ẩn', async () => {
    const list = vi.fn().mockRejectedValueOnce({ kind: 'offline' }).mockResolvedValue({ requests: [request(ids.c1, 'Minh')] });
    show({ listFriendRequests: list });
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('heading', { name: 'Minh' })).toBeTruthy();
    cleanup();
    const failing = vi.fn().mockRejectedValue({ kind: 'offline' });
    const { container } = show({ listFriendRequests: failing }, 'requests');
    await waitFor(() => expect(failing).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

describe('Tab Bạn bè khi chưa đủ điều kiện', () => {
  it.each(['guest', 'no_handle', 'restricted', 'pending_deletion'])('%s ⇒ không gọi lời mời hay gợi ý', async (ineligible) => {
    const me = vi.fn(async () => ({ ...eligibleMe, ineligible }) as never);
    const list = vi.fn();
    show({ me, listFriendRequests: list, listFriendSuggestions: list }, 'requests');
    show({ me, listFriendRequests: list, listFriendSuggestions: list }, 'suggestions');
    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(list).not.toHaveBeenCalled();
  });
});

describe('Công tắc Gợi ý mình cho người khác', () => {
  it('lưu ngay; lỗi thì trả công tắc về chỗ cũ', async () => {
    const setSuggestible = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('mạng'));
    render(<SuggestMeSwitch client={fakeClient({ setSuggestible }).client} initial />);
    const box = screen.getByRole('switch', { name: 'Gợi ý mình cho người khác' }) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(setSuggestible).toHaveBeenLastCalledWith(false);
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect((await screen.findByRole('alert')).textContent).toContain('Chưa lưu được');
    expect(box.checked).toBe(false);
  });

  it('Gateway cũ chưa có cài đặt này ⇒ không hiện', () => {
    const { container } = render(<SuggestMeSwitch client={fakeClient().client} initial={undefined} />);
    expect(container.textContent).toBe('');
  });
});
