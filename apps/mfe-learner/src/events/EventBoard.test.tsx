import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { request } from '@vietlearning/api-client';
import EventBoard from './EventBoard';
import EventPrivacy from './EventPrivacy';

const auth = vi.hoisted(() => ({
  changed: () => {}, info: vi.fn(), getAccountToken: vi.fn(), unsub: vi.fn()
}));
vi.mock('@vietlearning/api-client/session', () => ({ getAuthSession: () => ({
  info: auth.info, getAccountToken: auth.getAccountToken,
  onUserChange: (run: () => void) => { auth.changed = run; return auth.unsub; }
}) }));
vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const visible = { validForMs: 15_000, standings: [
  { alias: '12345678', rank: 1, score: 3, mine: false, identity: { name: 'Mai Linh', chibi: 'braids' } },
  { alias: '12345678', rank: 1, score: 3, mine: true, identity: null }
] };
const advance = async (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const on = () => screen.queryByText('Mai Linh') !== null;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  auth.info.mockResolvedValue({ kind: 'account', userId: 'viewer' });
  auth.getAccountToken.mockResolvedValue('test');
  api.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  learnerStore.getState().reset();
});

it('giới hạn 15 giây vẫn chạy khi yêu cầu kế tiếp treo, trùng bí danh không trộn dòng', async () => {
  api.mockResolvedValueOnce(visible).mockReturnValue(new Promise(() => {}));
  render(<EventBoard id="round" />);
  await advance();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('Bạn').closest('li')?.querySelector('img')).toBeNull();
  expect(screen.getByText('Mai Linh').closest('li')?.querySelector('img')).not.toBeNull();
  await api.mock.calls[0]![1].getToken?.();
  expect(auth.getAccountToken).toHaveBeenCalledWith('viewer', undefined);
  await advance(14_999);
  expect(api).toHaveBeenCalledTimes(2);
  expect(on()).toBe(true);
  await advance(1);
  expect(screen.queryByRole('list')).toBeNull();
});

it('không cộng thời gian chờ vào hạn do máy chủ cấp', async () => {
  api.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ ...visible, validForMs: 900 }), 1_200)));
  render(<EventBoard id="round" />);
  await advance();
  expect(api).toHaveBeenCalledTimes(1);
  await advance(1_200);
  expect(screen.queryByRole('list')).toBeNull();
});

it.each(['offline', 'pagehide', 'visibilitychange', 'account', 'unmount'])('bỏ tên, ngừng đọc và từ chối phản hồi cũ: %s', async reason => {
  let resolve!: (value: unknown) => void;
  api.mockResolvedValueOnce(visible).mockReturnValue(new Promise(r => { resolve = r; }));
  const view = render(<EventBoard id="round" />);
  await advance();
  expect(api).toHaveBeenCalledTimes(1);
  await advance(10_000);
  expect(api).toHaveBeenCalledTimes(2);
  expect(on()).toBe(true);
  act(() => {
    if (reason === 'account') auth.changed();
    else if (reason === 'unmount') view.unmount();
    else if (reason === 'visibilitychange') {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
    } else window.dispatchEvent(new Event(reason));
  });
  expect(on()).toBe(false);
  expect(api.mock.calls[1]![1].signal?.aborted).toBe(true);
  resolve(visible);
  await advance(20_000);
  expect(api).toHaveBeenCalledTimes(2);
  expect(on()).toBe(false);
});

it('tắt V2 chỉ lấy lại V1 được phép, không phục hồi người vừa bị gỡ', async () => {
  api.mockResolvedValueOnce(visible).mockRejectedValueOnce({ status: 404 }).mockResolvedValueOnce({ events: [
    { id: 'round', state: 'finalized', standings: [visible.standings[1]] }
  ] }).mockRejectedValue({ status: 403 });
  render(<EventBoard id="round" />);
  await advance();
  expect(on()).toBe(true);
  await advance(10_000);
  expect(on()).toBe(false);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(api.mock.calls[2]![0]).toBe('/v1/private-events');
  await advance(10_000);
  expect(screen.queryByRole('list')).toBeNull();
});

it('không tự tạo tài khoản khách để theo dõi bảng hoặc đọc tùy chọn', async () => {
  auth.info.mockResolvedValue({ kind: 'guest' });
  render(<MemoryRouter><EventPrivacy /><EventBoard id="round" /></MemoryRouter>);
  await advance(60_000);
  expect(api).not.toHaveBeenCalled();
});

it('chỉ gửi mã chibi khi xác nhận, không gửi lại khi lỗi', async () => {
  const entry = { id: 'round', name: 'Mai Linh', chibi: null, revision: 'rev1', title: 'Thử tài' };
  api.mockResolvedValueOnce({ events: [entry] }).mockResolvedValueOnce({ ...entry, revision: 'rev2', chibi: 'braids' })
    .mockRejectedValue({ status: 409 });
  render(<MemoryRouter><EventPrivacy /></MemoryRouter>);
  await advance();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'braids' } });
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ tên và chibi' }));
  await advance();
  expect(api.mock.calls[1]![1].body).toEqual({ revision: 'rev1', chibi: 'braids' });
  fireEvent.click(screen.getByRole('button', { name: 'Ẩn tên và chibi' }));
  await advance(10_000);
  expect(api.mock.calls[2]![1].body).toEqual({ revision: 'rev2', chibi: null });
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(3);
});
