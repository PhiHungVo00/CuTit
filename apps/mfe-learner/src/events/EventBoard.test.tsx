import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { request } from '@vietlearning/api-client';
import EventBoard from './EventBoard';
import PrivateEventsPanel from '../friends/PrivateEventsPanel';
import EventPrivacy from './EventPrivacy';
import { EventChibi } from './EventChibi';

vi.mock('./gate', () => ({ sharingEnabled: true }));
const paint = vi.hoisted(() => vi.fn());
vi.mock('../profile/chibiArt', () => ({ decodeChibi: (code: string) => code, exportChibi: paint }));

const auth = vi.hoisted(() => ({
  changed: () => {}, info: vi.fn(), getAccountToken: vi.fn(), unsub: vi.fn()
}));
vi.mock('@vietlearning/api-client/session', () => ({ AUTH_STORAGE_KEY: 'becutit.auth', getAuthSession: () => ({
  info: auth.info, getAccountToken: auth.getAccountToken,
  onUserChange: (run: () => void) => { auth.changed = run; return auth.unsub; }
}) }));
vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const visible = { validForMs: 15_000, standings: [
  { alias: '12345678', rank: 1, score: 3, mine: false, identity: { name: 'Mai Linh', avatar: null } },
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
  vi.unstubAllGlobals();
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

it('giữ thứ tự ba người và hạng đồng điểm do máy chủ trả', async () => {
  api.mockResolvedValueOnce({ ...visible, standings: [...visible.standings,
    { alias: 'third', rank: 3, score: 1, mine: false, identity: null }
  ] });
  render(<EventBoard id="round" />);
  await advance();
  const rows = screen.getAllByRole('listitem');
  expect(rows.map(row => row.getAttribute('value'))).toEqual(['1', '1', '3']);
  expect(rows.map(row => row.querySelector('bdi')?.textContent)).toEqual(['Mai Linh', 'Bạn', 'Bạn chơi third']);
  expect(rows[1].getAttribute('aria-current')).toBe('true');
  expect(rows[2].querySelector('[aria-hidden="true"] svg')).not.toBeNull();
  expect(rows[2].querySelector('img')).toBeNull();
  expect(rows[0].querySelector('img[alt=""]')).not.toBeNull();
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

it('tắt V3 chỉ lấy lại V1 được phép, không phục hồi người vừa bị gỡ', async () => {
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

const entry = { id: 'round', name: 'Mai Linh', avatar: null, mode: 'alias', revision: 'rev1', title: 'Thử tài' };

it('chỉ gửi ý định hiện/ẩn Hồ sơ sau xác nhận, không chọn lại kiểu tóc hay tự thử lại khi lỗi', async () => {
  api.mockResolvedValueOnce({ events: [entry] }).mockResolvedValueOnce({ ...entry, revision: 'rev2', mode: 'profile' })
    .mockRejectedValue({ status: 409 });
  render(<MemoryRouter><EventPrivacy /></MemoryRouter>);
  await advance();
  expect(api.mock.calls[0]![0]).toBe('/v1/private-events/sharing-v3');
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByText(/Cu Tít mặc định/)).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ tên và chibi' }));
  await advance();
  expect(api.mock.calls[1]![0]).toBe('/v1/private-events/round/sharing-v3');
  expect(api.mock.calls[1]![1].body).toEqual({ revision: 'rev1', showProfile: true });
  fireEvent.click(screen.getByRole('button', { name: 'Ẩn tên và chibi' }));
  await advance(10_000);
  expect(api.mock.calls[2]![1].body).toEqual({ revision: 'rev2', showProfile: false });
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(3);
});

it('có thể tắt lựa chọn trên ứng dụng cũ mà không phải đồng ý dùng Hồ sơ', async () => {
  api.mockResolvedValueOnce({ events: [{ ...entry, mode: 'legacy' }] }).mockResolvedValueOnce(entry);
  render(<MemoryRouter><EventPrivacy /></MemoryRouter>);
  await advance();
  expect(screen.getByRole('button', { name: 'Chia sẻ tên và chibi' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ẩn tên và chibi' }));
  await advance();
  expect(api.mock.calls[1]![1].body).toEqual({ revision: 'rev1', showProfile: false });
  expect(screen.queryByRole('button', { name: 'Ẩn tên và chibi' })).toBeNull();
});

it('đổi chibi hoặc thu quyền: thu hồi URL cũ, ảnh đang dựng xong muộn không xuất hiện', async () => {
  const create = vi.fn(() => 'blob:ephemeral');
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  });
  let complete!: (blob: Blob) => void;
  paint.mockResolvedValueOnce(new Blob()).mockReturnValueOnce(new Promise<Blob>(resolve => { complete = resolve; }));
  const view = render(<EventChibi avatar="50422000" />);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:ephemeral');
  view.rerender(<EventChibi avatar="01100111" />);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(revoke).toHaveBeenCalledWith('blob:ephemeral');
  expect(paint).toHaveBeenCalledTimes(2);
  expect(view.container.querySelector('img')).toBeNull();
  view.rerender(<EventChibi avatar={undefined} />);
  complete(new Blob());
  await advance();
  expect(view.container.querySelector('img')).toBeNull();
  expect(create).toHaveBeenCalledTimes(1);
});

it.each(['logout', 'switch', 'clear'])('khác cửa sổ: %s xóa xem trước, bảng điểm và chặn phản hồi cũ', async reason => {
  let finish!: (v: unknown) => void;
  const delayed = new Promise(resolve => { finish = resolve; });
  api.mockResolvedValueOnce({ events: [entry] }).mockResolvedValueOnce(visible).mockReturnValueOnce(delayed);
  render(<MemoryRouter><EventPrivacy /><EventBoard id="round" /></MemoryRouter>);
  await advance();
  expect(screen.getAllByText('Mai Linh')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ tên và chibi' }));
  expect(api).toHaveBeenCalledTimes(3);
  auth.info.mockResolvedValue(reason === 'switch' ? { kind: 'account', userId: 'other' } : null);
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: reason === 'clear' ? null : 'becutit.auth' })); });
  expect(screen.queryByText('Mai Linh')).toBeNull();
  expect(api.mock.calls.every(([, opts]) => opts.signal?.aborted)).toBe(true);
  finish({ ...entry, mode: 'profile' });
  await advance(20_000);
  expect(screen.queryByText('Mai Linh')).toBeNull();
  expect(api).toHaveBeenCalledTimes(3);
});

it('đổi token cùng người dùng ở tab khác đọc lại an toàn, không đóng vĩnh viễn', async () => {
  api.mockResolvedValueOnce({ events: [entry] }).mockResolvedValueOnce({ events: [{ ...entry, name: 'Tên mới' }] });
  render(<MemoryRouter><EventPrivacy /></MemoryRouter>);
  await advance();
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'theme' })); });
  expect(api).toHaveBeenCalledTimes(1);
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'becutit.auth' })); });
  expect(screen.queryByText('Mai Linh')).toBeNull();
  await advance();
  expect(api).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Tên mới')).toBeTruthy();
});

it('Sự kiện nhóm bật chia sẻ: chỉ hiển thị kết quả V3 của phiên đã xác thực, không ghép hàng cũ', async () => {
  const row = { id: 'round', title: 'Học cùng nhau', state: 'finalized',
    startsAt: '2099-01-01T00:00:00Z', endsAt: '2099-01-01T01:00:00Z', version: 1,
    standings: [{ alias: 'old-only', score: 5, rank: 1, mine: false }] };
  api.mockResolvedValueOnce({ events: [row] }).mockResolvedValueOnce(visible);
  render(<PrivateEventsPanel />);
  await advance();
  await act(async () => { await vi.dynamicImportSettled(); });
  await advance();
  expect(api.mock.calls.map(call => call[0])).toEqual(['/v1/private-events', '/v1/private-events/round/board-v3']);
  expect(screen.getByText('Mai Linh')).toBeTruthy();
  expect(screen.queryByText(/old-only/)).toBeNull();
  act(() => { auth.changed(); });
  expect(screen.queryByText('Mai Linh')).toBeNull();
  expect(screen.queryByText(/old-only/)).toBeNull();
});
