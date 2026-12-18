import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { Gate } from './Gate';
import { eligibleMe, fakeClient } from '../test/fakeClient';

const show = (client: ReturnType<typeof fakeClient>['client']) =>
  render(
    <MemoryRouter>
      <Gate client={client} title="Tin nhắn">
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
  it('chỉ phát khi ĐỦ điều kiện; khách / chưa khai tuổi / dưới 18 / bị hạn chế ⇒ không phát', async () => {
    const got = vi.fn();
    window.addEventListener(EV, got);
    try {
      show(fakeClient({ me: async () => me(null) }).client);
      await screen.findByText('NỘI DUNG CHAT');
      // sự kiện phát từ useEffect, có thể chạy SAU khi chữ đã lên DOM: phải chờ nó, không khẳng định ngay
      await waitFor(() => expect(got).toHaveBeenCalledTimes(1));
      cleanup();
      got.mockClear();
      for (const bad of ['guest', 'age_unknown', 'minor', 'no_handle', 'restricted', 'pending_deletion']) {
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
      const meFn = vi.fn(async () => (call++ === 0 ? me('age_unknown') : me(null)));
      const declareAge = vi.fn(async () => ({ isAdult: true, lockedUntil: null }));
      show(fakeClient({ me: meFn, declareAge }).client);
      const select = (await screen.findByLabelText('Năm sinh')) as HTMLSelectElement;
      fireEvent.change(select, { target: { value: '1990' } });
      fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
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

  it('khách ⇒ lời mời tạo tài khoản (link /dang-nhap), không vào chat', async () => {
    show(fakeClient({ me: async () => me('guest') }).client);
    const cta = await screen.findByRole('link', { name: 'Tạo tài khoản' });
    expect(cta.getAttribute('href')).toBe('/dang-nhap');
    expect(screen.queryByText('NỘI DUNG CHAT')).toBeNull();
  });

  it('chưa khai tuổi ⇒ chọn năm (select, không ô ngày); đủ 18 ⇒ tải lại điều kiện', async () => {
    const declareAge = vi.fn(async () => ({ isAdult: true, lockedUntil: null }));
    let call = 0;
    const meFn = vi.fn(async () => (call++ === 0 ? me('age_unknown') : me(null)));
    show(fakeClient({ me: meFn, declareAge }).client);
    const select = (await screen.findByLabelText('Năm sinh')) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(document.querySelector('input[type="date"]')).toBeNull();
    const save = screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true); // chưa chọn năm
    fireEvent.change(select, { target: { value: '1990' } });
    fireEvent.click(save);
    await waitFor(() => expect(declareAge).toHaveBeenCalledWith(1990));
    expect(await screen.findByText('NỘI DUNG CHAT')).toBeTruthy();
    // năm sinh không còn ở DOM, localStorage, sessionStorage, kho người học
    expect(document.body.innerHTML).not.toContain('1990');
    expect(JSON.stringify({ ...localStorage })).not.toContain('1990');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('1990');
    expect(JSON.stringify(learnerStore.getState())).not.toContain('1990');
  });

  it('khai chưa đủ 18 ⇒ màn giải thích thân thiện, học bình thường, không nội dung chat, không nhắc năm sinh', async () => {
    const declareAge = vi.fn(async () => ({ isAdult: false, lockedUntil: '2027-11-26T00:00:00.000Z' }));
    show(fakeClient({ me: async () => me('age_unknown'), declareAge }).client);
    fireEvent.change(await screen.findByLabelText('Năm sinh'), { target: { value: '2012' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(await screen.findByText('Tính năng này dành cho người từ 18 tuổi')).toBeTruthy();
    expect(screen.getByText(/vẫn học bài/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Về trang học' })).toBeTruthy();
    expect(screen.queryByText('NỘI DUNG CHAT')).toBeNull();
    expect(document.body.innerHTML).not.toContain('2012');
    expect(JSON.stringify({ ...localStorage })).not.toContain('2012');
  });

  it('server báo dưới 18 sẵn ⇒ màn giải thích', async () => {
    show(fakeClient({ me: async () => me('minor') }).client);
    expect(await screen.findByText('Tính năng này dành cho người từ 18 tuổi')).toBeTruthy();
  });

  it('lỗi khi lưu tuổi: báo lỗi không nhắc năm đã gửi, vẫn lưu lại được', async () => {
    const declareAge = vi.fn().mockRejectedValueOnce({ status: 500 }).mockResolvedValue({ isAdult: true, lockedUntil: null });
    show(fakeClient({ me: async () => me('age_unknown'), declareAge }).client);
    fireEvent.change(await screen.findByLabelText('Năm sinh'), { target: { value: '1985' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain('1985');
  });

  it('chưa có handle ⇒ đặt tên, gợi ý sẵn tên đăng nhập; trùng tên ⇒ báo chọn tên khác', async () => {
    const setHandle = vi.fn().mockRejectedValueOnce({ status: 409, code: 'handle_taken' }).mockResolvedValue({ handle: 'minh2' });
    show(fakeClient({ me: async () => me('no_handle', { handle: null, suggestedHandle: 'minh' }), setHandle }).client);
    const input = (await screen.findByLabelText('Tên bạn (handle)')) as HTMLInputElement;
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

  it('chưa có tên hiển thị ⇒ chỉ đúng nơi đặt tên trước khi lưu handle', async () => {
    const setHandle = vi.fn().mockRejectedValue({ status: 409, code: 'display_name_required' });
    show(fakeClient({ me: async () => me('no_handle', { suggestedHandle: 'minh' }), setHandle }).client);
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu tên' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Hãy đặt tên hiển thị trong Hồ sơ trước.');
    expect(screen.getByRole('link', { name: 'Mở Hồ sơ để đặt tên' }).getAttribute('href')).toBe('/ho-so/ten-hien-thi');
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
    await screen.findByLabelText('Tên bạn (handle)');
    expect(eligible).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' }));
    await screen.findByText('NỘI DUNG TÌM BẠN');
    await waitFor(() => expect(eligible).toHaveBeenCalledOnce());
  } finally {
    window.removeEventListener('becutit:chat-eligible', eligible);
  }
});
