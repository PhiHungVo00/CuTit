import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { Gate } from './Gate';
import { eligibleMe, fakeClient } from '../test/fakeClient';
// Gate tải màn đặt tên bằng lazy(): nạp sẵn để findBy không hết 1 giây vì lần biên dịch đầu.
import './HandleSetup';

const show = (client: ReturnType<typeof fakeClient>['client'], friendsOnly = false) =>
  render(
    <MemoryRouter>
      <Gate client={client} title="Tin nhắn" friendsOnly={friendsOnly}>
        <p>NỘI DUNG CHAT</p>
      </Gate>
    </MemoryRouter>
  );
const me = (ineligible: string | null, extra: object = {}) => ({ ...eligibleMe, ineligible, ...extra }) as never;

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  learnerStore.getState().reset();
});

describe('Sự kiện "đủ điều kiện chat" (Host dùng để hiện lời xin quyền thông báo)', () => {
  const EV = 'becutit:chat-eligible';
  it('chỉ phát khi ĐỦ điều kiện; khách / chưa có tên bạn bè / bị hạn chế ⇒ không phát', async () => {
    const got = vi.fn();
    window.addEventListener(EV, got);
    try {
      show(fakeClient({ me: async () => me(null) }).client);
      await screen.findByText('NỘI DUNG CHAT');
      // sự kiện phát từ useEffect, có thể chạy SAU khi chữ đã lên DOM: phải chờ nó, không khẳng định ngay
      await waitFor(() => expect(got).toHaveBeenCalledTimes(1));
      cleanup();
      got.mockClear();
      for (const bad of ['guest', 'no_handle', 'restricted', 'pending_deletion']) {
        show(fakeClient({ me: async () => me(bad) }).client);
        await waitFor(() => expect(screen.queryByText('NỘI DUNG CHAT')).toBeNull());
        await new Promise((r) => setTimeout(r, 20));
        cleanup();
      }
      expect(got).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(EV, got);
    }
  });

  it('chưa đặt handle rồi hoàn tất cổng ⇒ phát ngay lúc vừa đủ điều kiện', async () => {
    const got = vi.fn();
    window.addEventListener(EV, got);
    try {
      let call = 0;
      const meFn = vi.fn(async () => (call++ === 0 ? me('no_handle', { suggestedHandle: 'minh' }) : me(null)));
      const setHandle = vi.fn(async () => ({ handle: 'minh' }));
      show(fakeClient({ me: meFn, setHandle }).client);
      fireEvent.click(await screen.findByRole('button', { name: 'Lưu tên' }));
      expect(setHandle).toHaveBeenCalledWith('minh');
      await screen.findByText('NỘI DUNG CHAT');
      // sự kiện phát từ useEffect, có thể chạy SAU khi chữ đã lên DOM: phải chờ nó, không khẳng định ngay
      await waitFor(() => expect(got).toHaveBeenCalledTimes(1));
    } finally {
      window.removeEventListener(EV, got);
    }
  });
});

describe('Cổng điều kiện chat', () => {
  it('đủ điều kiện ⇒ vẽ nội dung', async () => {
    show(fakeClient({ me: async () => me(null) }).client);
    expect(await screen.findByText('NỘI DUNG CHAT')).toBeTruthy();
  });

  it('khách ⇒ lời mời tạo tài khoản (mở thẳng tab đăng ký), không vào chat', async () => {
    show(fakeClient({ me: async () => me('guest') }).client);
    const cta = await screen.findByRole('link', { name: 'Tạo tài khoản' });
    expect(cta.getAttribute('href')).toBe('/dang-nhap?tab=dang-ky');
    expect(screen.queryByText('NỘI DUNG CHAT')).toBeNull();
  });

  it.each(['age_unknown', 'minor'])('đọc phản hồi cũ (%s) mà không hỏi tuổi', async (reason) => {
    show(fakeClient({ me: async () => me(reason) }).client);
    expect(await screen.findByText('NỘI DUNG CHAT')).toBeTruthy();
    expect(screen.queryByLabelText('Năm sinh')).toBeNull();
  });

  it('chưa có handle ⇒ đặt tên, gợi ý sẵn tên đăng nhập; trùng tên ⇒ báo chọn tên khác', async () => {
    const setHandle = vi.fn().mockRejectedValueOnce({ status: 409, code: 'handle_taken' }).mockResolvedValue({ handle: 'minh2' });
    show(fakeClient({ me: async () => me('no_handle', { handle: null, suggestedHandle: 'minh' }), setHandle }).client);
    const input = (await screen.findByLabelText('@tên để tìm kiếm')) as HTMLInputElement;
    expect(input.value).toBe('minh');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' }));
    expect((await screen.findByRole('alert')).textContent).toContain('có người dùng rồi');
    expect(setHandle).toHaveBeenCalledWith('minh');
    fireEvent.change(input, { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' }));
    expect((await screen.findByRole('alert')).textContent).toContain('chưa hợp lệ');
  });

  it('bị khóa chat / chờ xóa ⇒ có giải thích', async () => {
    show(fakeClient({ me: async () => me('restricted') }).client);
    expect(await screen.findByText('Tin nhắn đang tạm khóa')).toBeTruthy();
    cleanup();
    show(fakeClient({ me: async () => me('pending_deletion') }).client);
    expect(await screen.findByText('Tài khoản đang chờ xóa')).toBeTruthy();
  });

  it('lỗi mạng ⇒ có nút Thử lại (không màn trắng); 404 (chưa bật) ⇒ nói chưa mở, vẫn học được', async () => {
    const meFn = vi.fn().mockRejectedValueOnce({ kind: 'offline' }).mockResolvedValue(me(null));
    show(fakeClient({ me: meFn }).client);
    expect((await screen.findByRole('alert')).textContent).toContain('Phần này cần mạng');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('NỘI DUNG CHAT')).toBeTruthy();
    cleanup();
    show(fakeClient({ me: async () => Promise.reject({ status: 404 }) }).client);
    expect((await screen.findByRole('alert')).textContent).toContain('chưa mở');
    expect(screen.getByRole('link', { name: 'Về trang học' })).toBeTruthy();
  });
});

it('Gateway tắt chat: không mở màn hay xin thông báo, vẫn cho tìm bạn', async () => {
  const got = vi.fn();
  window.addEventListener('becutit:chat-eligible', got);
  try {
    const { client } = fakeClient({ me: async () => me(null, { chatAvailable: false }) });
    show(client);
    await screen.findByText(/Tin nhắn chưa mở/);
    expect(screen.queryByText('NỘI DUNG CHAT')).toBeNull();
    cleanup();
    render(<MemoryRouter><Gate friendsOnly client={client} title="Tìm"><p>TÌM BẠN</p></Gate></MemoryRouter>);
    await screen.findByText('TÌM BẠN');
    expect(got).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('becutit:chat-eligible', got);
  }
});

it.each([true, undefined])('đặt handle ở màn Tìm bạn báo đủ điều kiện khi máy chủ cho phép (chatAvailable=%s)', async (chatAvailable) => {
  const eligible = vi.fn();
  window.addEventListener('becutit:chat-eligible', eligible);
  let named = false;
  const { client } = fakeClient({
    me: async () => me(named ? null : 'no_handle', { chatAvailable, handle: named ? 'mainguyen' : null, suggestedHandle: 'mainguyen' }),
    setHandle: async (handle) => { named = true; return { handle }; }
  });
  try {
    render(<MemoryRouter><Gate friendsOnly client={client} title="Tìm bạn"><p>NỘI DUNG TÌM BẠN</p></Gate></MemoryRouter>);
    await screen.findByLabelText('@tên để tìm kiếm');
    expect(screen.queryByLabelText('Tên bạn bè nhìn thấy')).toBeNull();
    expect(eligible).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' }));
    await screen.findByText('NỘI DUNG TÌM BẠN');
    await waitFor(() => expect(eligible).toHaveBeenCalledOnce());
  } finally {
    window.removeEventListener('becutit:chat-eligible', eligible);
  }
});

describe('Đặt tên ở màn Tìm bạn', () => {
  const nameLabel = 'Tên bạn bè nhìn thấy';
  const handleLabel = '@tên để tìm kiếm';
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' }));

  it('báo lỗi đúng ô, lưu tên trước và chỉ thử lại handle khi bị trùng', async () => {
    let displayName: string | null = null;
    let handle: string | null = null;
    const setDisplayName = vi.fn(async (name: string) => { displayName = name; });
    const setHandle = vi.fn(async (value: string) => {
      expect(displayName).toBe('Mai Anh');
      if (value === 'maianh') throw { code: 'handle_taken' };
      handle = value;
      return { handle: value };
    });
    show(fakeClient({
      me: async () => me(handle ? null : 'no_handle', { handle, suggestedHandle: null }),
      listFriends: async () => ({ displayName, friends: [] }),
      setDisplayName,
      setHandle
    }).client, true);

    const name = await screen.findByLabelText(nameLabel);
    const username = screen.getByLabelText(handleLabel);
    save();
    expect(name.getAttribute('aria-describedby')).toBe('friend-display-name-error');
    expect(username.getAttribute('aria-describedby')).toContain('handle-error');
    expect(setDisplayName).not.toHaveBeenCalled();
    expect(setHandle).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: '  Mai   Anh ' } });
    fireEvent.change(username, { target: { value: '@MAIANH' } });
    save();
    expect((await screen.findByRole('alert')).textContent).toContain('có người dùng rồi');
    expect(screen.queryByLabelText(nameLabel)).toBeNull();
    expect(username.getAttribute('aria-invalid')).toBe('true');
    expect(setDisplayName).toHaveBeenCalledWith('Mai Anh');
    expect(setHandle).toHaveBeenCalledWith('maianh');

    fireEvent.change(username, { target: { value: 'maianh2' } });
    save();
    await screen.findByText('NỘI DUNG CHAT');
    expect(setDisplayName).toHaveBeenCalledOnce();
    expect(setHandle).toHaveBeenCalledTimes(2);
  });

  it('đã có handle: chỉ hỏi tên, phản hồi lỗi ở ô tên rồi mở nội dung sau khi lưu', async () => {
    let displayName: string | null = null;
    const setDisplayName = vi.fn(async (name: string) => { displayName = name; }).mockRejectedValueOnce(new Error('offline'));
    const setHandle = vi.fn();
    show(fakeClient({ me: async () => eligibleMe, listFriends: async () => ({ friends: [], displayName }), setDisplayName, setHandle }).client, true);
    const name = await screen.findByLabelText(nameLabel);
    expect(screen.queryByLabelText(handleLabel)).toBeNull();
    fireEvent.change(name, { target: { value: 'Mai Anh' } });
    save();
    await screen.findByRole('alert');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(setHandle).not.toHaveBeenCalled();
    save();
    await screen.findByText('NỘI DUNG CHAT');
    expect(setHandle).not.toHaveBeenCalled();
  });

  it('khách đi qua cổng tạo tài khoản, không đọc hồ sơ hay hiện form', async () => {
    const listFriends = vi.fn();
    show(fakeClient({ me: async () => me('guest'), listFriends }).client, true);
    expect((await screen.findByRole('link', { name: 'Tạo tài khoản' })).getAttribute('href')).toBe('/dang-nhap?tab=dang-ky');
    expect(screen.queryByLabelText(nameLabel)).toBeNull();
    expect(listFriends).not.toHaveBeenCalled();
  });
});
