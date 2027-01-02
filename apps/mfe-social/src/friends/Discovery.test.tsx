import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { FRIENDS_CHANGED_EVENT, FriendDiscovery, friendsChanged, SuggestMeSwitch } from './Discovery';
import { eligibleMe, fakeClient, ids } from '../test/fakeClient';
import type { SocialRest } from '../client/types';

const person = (n: number, over = {}) => ({ id: String(n).padStart(32, '0'), displayName: `Người ${n}`, mutualFriends: 2, sharedGroup: null, ...over });
const request = (id: string, displayName: string) => ({ id, from: { displayName }, createdAt: '2026-12-29T09:00:00.000Z' });
const show = (over: Partial<SocialRest> = {}, only?: 'requests' | 'suggestions') =>
  render(<MemoryRouter><FriendDiscovery client={fakeClient({ me: async () => eligibleMe as never, ...over }).client} only={only} chat /></MemoryRouter>);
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
    const button = row('Người 1').getByRole('button', { name: 'Thêm bạn' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect((await row('Người 1').findByRole('status')).textContent).toBe('Đã gửi lời mời');
    expect(inviteSuggestion).toHaveBeenCalledTimes(1);
    expect(inviteSuggestion).toHaveBeenCalledWith(person(1).id);
    expect(row('Người 2').getByRole('button', { name: 'Thêm bạn' })).toBeTruthy();
  });

  it('nêu tên bạn chung để nhận ra người quen', async () => {
    show({
      listFriendSuggestions: async () => ({ suggestions: [person(1, { mutualFriends: 1, mutualNames: ['Mai'] }), person(2, { mutualNames: ['Mai', 'Tú'] }), person(3, { mutualFriends: 4, mutualNames: ['Mai', 'Tú'], sharedGroup: 'Lớp tối' })] }),
      listFriendRequests: async () => ({ requests: [{ ...request(ids.c1, 'Minh'), mutualFriends: 1, mutualNames: ['Hoa'] }] })
    });
    for (const text of ['Mai là bạn chung', 'Mai và Tú là bạn chung', 'Mai và 3 bạn chung khác · Cùng nhóm Lớp tối', 'Hoa là bạn chung']) expect(await screen.findByText(text)).toBeTruthy();
  });

  it('bấm nhầm thì hủy lời mời ngay; Gateway cũ không trả mã thì không có nút Hủy', async () => {
    const cancelFriendRequest = vi.fn(async () => undefined);
    show({
      cancelFriendRequest,
      inviteSuggestion: async (id) => ({ status: 'pending', ...(id === person(1).id && { requestId: ids.c2 }) }),
      listFriendSuggestions: async () => ({ suggestions: [person(1), person(2)] })
    });
    await screen.findByRole('heading', { name: 'Người 1' });
    for (const name of ['Người 1', 'Người 2']) {
      fireEvent.click(row(name).getByRole('button', { name: 'Thêm bạn' }));
      await row(name).findByRole('status');
    }
    expect(row('Người 2').queryByRole('button')).toBeNull();
    const cancelBtn = row('Người 1').getByRole('button', { name: 'Hủy lời mời' });
    expect(cancelBtn.textContent).toBe('Hủy lời mời');
    expect(cancelBtn.className).toContain('quiet');
    expect(parseInt(cancelBtn.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
    fireEvent.click(cancelBtn);
    expect(await row('Người 1').findByRole('button', { name: 'Thêm bạn' })).toBeTruthy();
    expect(cancelFriendRequest).toHaveBeenCalledWith(ids.c2);
  });

  it('hàng gọn dùng ảnh 44px và nút biểu tượng ✕; dải gợi ý trên tab giữ nguyên ảnh 76px và chữ Gỡ', async () => {
    show({ listFriendSuggestions: async () => ({ suggestions: [person(1)] }) });
    await screen.findByRole('heading', { name: 'Người 1' });
    const rowLi = screen.getByRole('heading', { name: 'Người 1' }).closest('li')!;
    expect(rowLi.querySelector('.avatar')!.getAttribute('style')).toContain('width: 44px');
    expect(row('Người 1').getByRole('button', { name: 'Bỏ gợi ý Người 1' }).textContent).toBe('✕');
    cleanup();
    show({ listFriendSuggestions: async () => ({ suggestions: [person(1)] }) }, 'suggestions');
    await screen.findByRole('heading', { name: 'Người 1' });
    const cardLi = screen.getByRole('heading', { name: 'Người 1' }).closest('li')!;
    expect(cardLi.querySelector('.avatar')!.getAttribute('style')).toContain('width: 76px');
    expect(row('Người 1').getByRole('button', { name: 'Bỏ gợi ý Người 1' }).textContent).toBe('Gỡ');
  });

  it('ảnh: đọc theo mã trong danh sách, không đọc lại sau khi mời, thu hồi khi rời màn', async () => {
    const revoke = vi.fn();
    const before = URL.revokeObjectURL;
    URL.revokeObjectURL = revoke;
    try {
      const personPhoto = vi.fn(async () => 'blob:anh');
      const { container, unmount } = show({ personPhoto, listFriendSuggestions: async () => ({ suggestions: [person(1)] }) });
      await waitFor(() => expect(container.querySelector('li img')?.getAttribute('src')).toBe('blob:anh'));
      fireEvent.click(row('Người 1').getByRole('button', { name: 'Thêm bạn' }));
      await row('Người 1').findByRole('status');
      expect(container.querySelector('li img')).toBeTruthy();
      expect(personPhoto.mock.calls).toEqual([[{ kind: 'suggestion', id: person(1).id }, expect.anything()]]);
      unmount();
      expect(revoke).toHaveBeenCalledWith('blob:anh');
    } finally {
      URL.revokeObjectURL = before;
    }
  });

  it('bên kia cũng đang mời ⇒ thành bạn ngay và báo tab Bạn bè tải lại', async () => {
    const changed = vi.fn();
    window.addEventListener(FRIENDS_CHANGED_EVENT, changed);
    show({ inviteSuggestion: async () => ({ status: 'accepted' }), listFriendSuggestions: async () => ({ suggestions: [person(1)] }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm bạn' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Thêm bạn' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Mục này không còn nữa.');
    expect(screen.queryByText('Người 2')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Những người bạn có thể biết' })).toBeNull();
  });

  it('hết lượt mời trong ngày ⇒ câu riêng, nút bấm lại được', async () => {
    show({ inviteSuggestion: async () => Promise.reject({ status: 429, code: 'request_limit' }), listFriendSuggestions: async () => ({ suggestions: [person(1)] }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm bạn' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ngày mai');
    expect(screen.getByRole('button', { name: 'Thêm bạn' })).toHaveProperty('disabled', false);
  });

  it('hiện năm người trước, bấm Xem thêm mới ra hết', async () => {
    show({ listFriendSuggestions: async () => ({ suggestions: [1, 2, 3, 4, 5, 6, 7].map((n) => person(n)) }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Xem thêm (2)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
  });
});

describe('Lời mời đến', () => {
  it('Chấp nhận thì nhắn tin được ngay tại hàng; Xóa thì hàng biến mất', async () => {
    const respond = vi.fn(async (_id: string, accept: boolean) => (accept ? ids.c2 : undefined));
    const changed = vi.fn();
    window.addEventListener(FRIENDS_CHANGED_EVENT, changed);
    show({ respondFriendRequest: respond, listFriendRequests: async () => ({ requests: [request(ids.c1, 'Minh'), request(ids.c2, 'Lan')] }) });
    await screen.findByRole('heading', { name: 'Minh' });
    expect(row('Minh').getByRole('button', { name: 'Xóa' }).textContent).toBe('Xóa');
    fireEvent.click(row('Minh').getByRole('button', { name: 'Chấp nhận' }));
    expect((await row('Minh').findByRole('status')).textContent).toBe('Đã là bạn');
    expect(row('Minh').getByRole('link', { name: 'Nhắn tin' }).getAttribute('href')).toBe(`/tin-nhan/ban-be/${ids.c2}`);
    expect(respond).toHaveBeenCalledWith(ids.c1, true);
    expect(changed).toHaveBeenCalledTimes(1);
    fireEvent.click(row('Lan').getByRole('button', { name: 'Xóa' }));
    await waitFor(() => expect(screen.queryByText('Lan')).toBeNull());
    expect(respond).toHaveBeenCalledWith(ids.c2, false);
    window.removeEventListener(FRIENDS_CHANGED_EVENT, changed);
  });

  it('tải lại giữ nguyên danh sách lời mời cũ; đổi tài khoản (client) mới xóa ngay', async () => {
    let finishReload!: (v: { requests: ReturnType<typeof request>[] }) => void;
    let finishSwitch!: (v: { requests: ReturnType<typeof request>[] }) => void;
    const list1 = vi.fn()
      .mockResolvedValueOnce({ requests: [request(ids.c1, 'Minh')] })
      .mockImplementationOnce(() => new Promise((resolve) => { finishReload = resolve; }));
    const list2 = vi.fn(() => new Promise<{ requests: ReturnType<typeof request>[] }>((resolve) => { finishSwitch = resolve; }));
    const c1 = fakeClient({ me: async () => eligibleMe as never, listFriendRequests: list1 }).client;
    const c2 = fakeClient({ me: async () => eligibleMe as never, listFriendRequests: list2 }).client;
    const { rerender } = render(<MemoryRouter><FriendDiscovery client={c1} chat /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Minh' })).toBeTruthy();

    friendsChanged('find');
    await waitFor(() => expect(list1).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('heading', { name: 'Minh' })).toBeTruthy();

    finishReload({ requests: [request(ids.c2, 'Lan')] });
    expect(await screen.findByRole('heading', { name: 'Lan' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Minh' })).toBeNull();

    rerender(<MemoryRouter><FriendDiscovery client={c2} chat /></MemoryRouter>);
    expect(screen.queryByRole('heading', { name: 'Lan' })).toBeNull();
    await waitFor(() => expect(list2).toHaveBeenCalledTimes(1));
    finishSwitch({ requests: [] });
  });

  it('lỗi chấp nhận/xóa hiện cạnh mục lời mời; lỗi thêm/hủy/bỏ gợi ý hiện cạnh mục gợi ý', async () => {
    show({
      listFriendRequests: async () => ({ requests: [request(ids.c1, 'Minh')] }),
      listFriendSuggestions: async () => ({ suggestions: [person(1)] }),
      respondFriendRequest: async () => Promise.reject(new Error('mạng')),
      dismissSuggestion: async () => Promise.reject(new Error('mạng'))
    });
    const reqSection = (await screen.findByRole('heading', { name: /Lời mời kết bạn/ })).closest('section')!;
    const suggSection = screen.getByRole('heading', { name: 'Những người bạn có thể biết' }).closest('section')!;

    fireEvent.click(within(reqSection).getByRole('button', { name: 'Chấp nhận' }));
    expect(await within(reqSection).findByRole('alert')).toBeTruthy();
    expect(within(suggSection).queryByRole('alert')).toBeNull();

    fireEvent.click(within(suggSection).getByRole('button', { name: 'Bỏ gợi ý Người 1' }));
    expect(await within(suggSection).findByRole('alert')).toBeTruthy();
  });

  it('không có lời mời lẫn gợi ý ⇒ chỉ cách khác ở màn Thêm bạn; kết bạn ở chỗ khác trên màn ⇒ tải lại', async () => {
    const list = vi.fn().mockResolvedValueOnce({ requests: [request(ids.c1, 'Minh')] }).mockResolvedValue({ requests: [] });
    show({ listFriendRequests: list });
    await screen.findByRole('heading', { name: 'Minh' });
    friendsChanged('find');
    expect(await screen.findByText(/Chưa có ai để gợi ý/)).toBeTruthy();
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
