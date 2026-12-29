import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { CU_CAST } from '@vietlearning/ui/cu';
import { FindFriendScreen } from './FindFriend';
import { InviteScreen } from './Invite';
import { eligibleMe, fakeClient, ids } from '../test/fakeClient';
import type { SocialRest } from '../client/types';

const find = (over: Partial<SocialRest> = {}) => {
  const f = fakeClient({ me: async () => eligibleMe as never, ...over });
  render(
    <MemoryRouter>
      <FindFriendScreen client={f.client} />
    </MemoryRouter>
  );
  return f;
};
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

describe('Tìm bạn bằng handle', () => {
  it.each([['vi', 'Thêm bạn'], ['en', 'Add a friend']] as const)('chỉ hiện một tiêu đề chính (%s)', async (uiLanguage, title) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    find();
    const name = new RegExp(`^${title}$`);
    expect(await screen.findByRole('heading', { name })).toBeTruthy();
    expect(screen.getAllByRole('heading', { name }).map((h) => h.tagName)).toEqual(['H1']);
  });

  it('chỉ trang trí Mai trên thanh Thêm bạn, không thêm nhãn cho trình đọc màn hình', async () => {
    find();
    await screen.findByLabelText('Tên bạn (handle)');
    const header = screen.getByRole('heading', { name: 'Thêm bạn' }).closest('header');
    const art = header?.querySelector('img');
    expect(art?.getAttribute('src')).toBe(CU_CAST.mai);
    expect(art?.getAttribute('alt')).toBe('');
  });

  it('nhập handle (chuẩn hóa chữ thường, bỏ @) ⇒ gửi lời mời', async () => {
    const create = vi.fn(async () => ({ status: 'pending' as const }));
    find({ createFriendRequest: create });
    fireEvent.change(await screen.findByLabelText('Tên bạn (handle)'), { target: { value: ' @Thu_Ha ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lời mời' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('thu_ha'));
    expect((await screen.findByRole('status')).textContent).toContain('Đã gửi lời mời');
  });

  it('handle_not_found hiện MỘT câu trung tính; tên sai định dạng không gọi server', async () => {
    const create = vi.fn().mockRejectedValue({ status: 404, code: 'handle_not_found' });
    find({ createFriendRequest: create });
    const input = await screen.findByLabelText('Tên bạn (handle)');
    fireEvent.change(input, { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lời mời' }));
    expect((await screen.findByRole('alert')).textContent).toContain('chưa hợp lệ');
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'nguoi.la' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lời mời' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Không tìm thấy người này. Kiểm tra lại tên bạn.'));
  });

  it('hết lượt lời mời trong ngày ⇒ câu riêng', async () => {
    find({ createFriendRequest: async () => Promise.reject({ status: 429, code: 'request_limit' }) });
    fireEvent.change(await screen.findByLabelText('Tên bạn (handle)'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lời mời' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ngày mai');
  });

  it('bên kia cũng vừa mời mình ⇒ báo đã là bạn, không báo "đã gửi lời mời"', async () => {
    find({ createFriendRequest: async () => ({ status: 'accepted' }) });
    fireEvent.change(await screen.findByLabelText('Tên bạn (handle)'), { target: { value: 'thu_ha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lời mời' }));
    expect((await screen.findByRole('status')).textContent).toContain('Hai bạn đã là bạn rồi');
  });

  it('hiện tên bạn bè của mình để gửi cho người khác', async () => {
    find();
    expect(await screen.findByText(new RegExp(`Tên bạn bè của bạn là ${eligibleMe.handle}`))).toBeTruthy();
  });

  it('khách ⇒ lời mời tạo tài khoản thay vì ô tìm bạn', async () => {
    find({ me: async () => ({ ...eligibleMe, ineligible: 'guest' }) as never });
    expect(await screen.findByRole('link', { name: 'Tạo tài khoản' })).toBeTruthy();
    expect(screen.queryByLabelText('Tên bạn (handle)')).toBeNull();
  });
});

describe('Nhập mã mời (/moi/:code)', () => {
  const invite = (client: ReturnType<typeof fakeClient>['client'], code?: string) =>
    render(
      <MemoryRouter>
        <InviteScreen client={client} code={code} />
      </MemoryRouter>
    );

  it('điền sẵn mã từ link; kết bạn xong ⇒ Cu Tít khen + về Bạn bè (không cần đủ điều kiện chat)', async () => {
    const accept = vi.fn(async () => ({ friend: { displayName: 'Minh' } }));
    invite(fakeClient({ acceptInvite: accept }).client, 'abcd2345');
    expect((screen.getByLabelText('Mã mời của bạn bè') as HTMLInputElement).value).toBe('ABCD2345');
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith('ABCD2345'));
    expect(await screen.findByText('Đã kết bạn với Minh!')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Về màn Bạn bè' }).getAttribute('href')).toBe('/ban-be');
  });

  it('mã sai/hết hạn/của mình ⇒ câu riêng; mã sai định dạng không gọi server', async () => {
    const accept = vi.fn().mockRejectedValue({ status: 400, code: 'invite_invalid' });
    invite(fakeClient({ acceptInvite: accept }).client);
    const input = screen.getByLabelText('Mã mời của bạn bè');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Mã không đúng');
    expect(accept).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'ZZZZ2222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(accept).toHaveBeenCalled());
    accept.mockRejectedValue({ status: 400, code: 'self_invite' });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('của chính bạn'));
  });

  it('chưa có tên hiển thị ⇒ hỏi tên ngay tại màn, giữ nguyên mã rồi kết bạn', async () => {
    let named = false;
    const setDisplayName = vi.fn(async () => void (named = true));
    const accept = vi.fn(async () => (named ? { friend: { displayName: 'Minh' } } : Promise.reject({ status: 409, code: 'display_name_required' })));
    invite(fakeClient({ acceptInvite: accept, setDisplayName }).client, 'ABCD2345');
    expect(screen.queryByLabelText('Tên hiển thị của bạn')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    fireEvent.change(await screen.findByLabelText('Tên hiển thị của bạn'), { target: { value: ' An ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect(await screen.findByText('Đã kết bạn với Minh!')).toBeTruthy();
    expect(setDisplayName).toHaveBeenCalledWith('An');
    expect(accept).toHaveBeenLastCalledWith('ABCD2345');
  });
});
