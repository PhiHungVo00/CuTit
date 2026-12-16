import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { DisplayNameScreen } from './DisplayNameScreen';

const mock = vi.hoisted(() => ({
  request: vi.fn(),
  info: vi.fn(),
  getToken: vi.fn(),
  getUserToken: vi.fn(),
  onUserChange: vi.fn()
}));
vi.mock('@vietlearning/api-client', () => ({ request: mock.request }));
vi.mock('@vietlearning/api-client/session', () => ({
  AUTH_STORAGE_KEY: 'becutit.auth',
  getAuthSession: () => mock
}));
const account = (userId: string) => ({ userId, kind: 'account' });
const field = () => screen.findByRole('textbox', { name: 'Tên hiển thị cho bạn bè' });
const save = () => screen.getByRole('button', { name: 'Lưu tên' });
const view = () => render(<MemoryRouter initialEntries={['/ho-so/ten-hien-thi']}>
  <Routes>
    <Route path="/ho-so/ten-hien-thi" element={<DisplayNameScreen />} />
    <Route path="/ho-so" element={<p>Về Hồ sơ</p>} />
  </Routes>
</MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  mock.info.mockResolvedValue(account('a'));
  mock.onUserChange.mockReturnValue(() => undefined);
  mock.getUserToken.mockResolvedValue('local-mock-token');
  mock.request.mockResolvedValue({ displayName: 'Lan' });
});
afterEach(() => { cleanup(); learnerStore.getState().reset(); });

describe('Tên hiển thị riêng trong Hồ sơ', () => {
  it('điền sẵn, từ chối ký tự sai và gửi một PUT bằng đúng chủ phiên', async () => {
    mock.request.mockImplementation(async (_path, opt) => {
      await opt.getToken();
      return { displayName: 'Lan' };
    });
    view();
    const input = await field();
    expect((input as HTMLInputElement).value).toBe('Lan');
    fireEvent.change(input, { target: { value: 'lan@example.net' } });
    fireEvent.click(save());
    expect((await screen.findByRole('alert')).textContent).toContain('Tên chưa hợp lệ');
    expect(mock.request).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: '  Lan  Anh  ' } });
    fireEvent.click(save());
    await screen.findByText('Về Hồ sơ');
    expect(mock.request.mock.calls[1][0]).toBe('/v1/friends/profile');
    expect(mock.request.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: { displayName: 'Lan Anh' } });
    expect(mock.getUserToken).toHaveBeenLastCalledWith(account('a'), undefined);
  });

  it('HTTP 400 giữ form và nội dung; Back không lưu lại', async () => {
    mock.request.mockResolvedValueOnce({ displayName: 'Lan' }).mockRejectedValueOnce({ status: 400 });
    view();
    fireEvent.change(await field(), { target: { value: 'Lan Anh' } });
    fireEvent.click(save());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Tên chưa hợp lệ');
    expect((await field() as HTMLInputElement).value).toBe('Lan Anh');
    fireEvent.click(screen.getByRole('link', { name: 'Quay lại' }));
    await screen.findByText('Về Hồ sơ');
    expect(mock.request).toHaveBeenCalledTimes(2);
  });

  it('đổi tài khoản giữa lúc lưu: hủy kết quả cũ, tải tên đúng phiên và không chuyển trang cũ', async () => {
    let end!: (result: { displayName: string }) => void;
    mock.request.mockResolvedValueOnce({ displayName: 'Lan' })
      .mockReturnValueOnce(new Promise((resolve) => { end = resolve; }))
      .mockResolvedValueOnce({ displayName: 'Minh' });
    view();
    fireEvent.change(await field(), { target: { value: 'Lan Anh' } });
    fireEvent.click(save());
    // Một thao tác gửi khi khóa, không gửi trùng.
    expect(screen.getByRole('button', { name: 'Đang lưu…' })).toHaveProperty('disabled', true);
    await waitFor(() => expect(mock.request).toHaveBeenCalledTimes(2));
    mock.info.mockResolvedValue(account('b'));
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'becutit.auth' })));
    await waitFor(() => expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Minh'));
    expect(mock.request.mock.calls[1][1].signal.aborted).toBe(true);
    await act(async () => end({ displayName: 'Lan Anh' }));
    expect(screen.queryByText('Về Hồ sơ')).toBeNull();
    expect((await field() as HTMLInputElement).value).toBe('Minh');
  });
});
