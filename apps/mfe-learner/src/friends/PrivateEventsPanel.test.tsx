import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { request } from '@vietlearning/api-client';
import { learnerStore } from '@vietlearning/state';
import PrivateEventsPanel from './PrivateEventsPanel';

// Những tình huống này kiểm tra bảng V1 trong phản hồi danh sách.
// Nhánh bật chia sẻ và đọc danh tính riêng được kiểm tra ở EventBoard.test.tsx.
vi.mock('../events/gate', () => ({ sharingEnabled: false }));
vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const event = { id: 'one', title: 'Ôn từ', startsAt: '2099-01-01T00:00:00Z', endsAt: '2099-01-01T01:00:00Z', version: 1 };
beforeEach(() => {
  api.mockReset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => { cleanup(); vi.useRealTimers(); learnerStore.getState().reset(); });

it.each([403, 404])('ẩn khi cổng đóng hoặc mất quyền: %i', async (status) => {
  api.mockRejectedValueOnce({ status });
  render(<PrivateEventsPanel />);
  await waitFor(() => expect(api).toHaveBeenCalledOnce());
  expect(screen.queryByRole('region')).toBeNull();
});
it('buộc xác nhận chia sẻ điểm và không lưu lựa chọn', async () => {
  api.mockResolvedValueOnce({ events: [{ ...event, state: 'invited' }] })
    .mockResolvedValueOnce({ ...event, state: 'waiting' });
  render(<PrivateEventsPanel />);
  const b = await screen.findByRole('button', { name: 'Tham gia' }) as HTMLButtonElement;
  expect(b.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(b);
  await screen.findByText('Đã tham gia. Chờ giờ mở đề.');
  expect(api).toHaveBeenLastCalledWith('/v1/private-events/one', expect.objectContaining({ body: { action: 'join', consent: true } }));
  expect(screen.queryByText('Bảng điểm nhóm')).toBeNull();
});
it('đổi sang tiếng Anh; khi tải lại bị từ chối không được giữ bảng cũ', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  api.mockResolvedValueOnce({ events: [{ ...event, state: 'finalized', standings: [
    { alias: '1b222222', score: 5, rank: 1, mine: false }
  ] }] }).mockRejectedValueOnce({ status: 404 });
  render(<PrivateEventsPanel />);
  await screen.findByText(/1b222222/);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(screen.queryByText(/1b222222/)).toBeNull());
});

const waiting = { ...event, state: 'waiting' };
const opened = { events: [{ ...event, state: 'play', questions: Array.from({ length: 5 }, () => ({
  prompt: 'xin chào', options: ['hello', 'book', 'apple', 'moon']
})) }] };

function defer() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  return { promise, resolve };
}

it.each([
  ['tải lại', 1_300],
  ['đăng ký', 1_300],
  ['đăng ký', 1_050]
] as const)('%s kéo dài %i ms qua giờ mở: chỉ đọc lại một lần, không lặp thao tác', async (kind, duration) => {
  vi.useFakeTimers({ now: Date.parse(event.startsAt) - 1_000 });
  const joining = kind === 'đăng ký';
  const old = defer(), fresh = defer();
  api.mockResolvedValueOnce({ events: [joining ? { ...event, state: 'invited' } : waiting] })
    .mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  await act(async () => { render(<PrivateEventsPanel />); });
  if (joining) fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: joining ? 'Tham gia' : 'Cập nhật' }));
  act(() => vi.advanceTimersByTime(duration));
  expect(api).toHaveBeenCalledTimes(2);
  await act(async () => { old.resolve(joining ? waiting : { events: [waiting] }); });
  expect(api).toHaveBeenCalledTimes(3);
  expect(api.mock.calls[2][0]).toBe('/v1/private-events');
  if (joining) expect(screen.queryByText(/Chờ giờ mở đề/)).toBeNull();
  // Phản hồi cũ có thể về trong 200 ms trước khi bộ hẹn giờ kịp chạy.
  act(() => vi.advanceTimersByTime(500));
  await act(async () => { fresh.resolve(opened); });
  expect(screen.getByText('xin chào')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(3);
  expect(api.mock.calls.filter(([, opts]) => opts?.body)).toHaveLength(joining ? 1 : 0);
});

it('phản hồi đầu tiên về muộn: kiểm lại giờ mở dù chưa có bộ hẹn giờ', async () => {
  vi.useFakeTimers({ now: Date.parse(event.startsAt) - 1_000 });
  const old = defer();
  api.mockReturnValueOnce(old.promise).mockResolvedValueOnce(opened);
  render(<PrivateEventsPanel />);
  act(() => vi.advanceTimersByTime(1_500));
  await act(async () => { old.resolve({ events: [waiting] }); });
  expect(screen.getByText('xin chào')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(2);
});

it('rời màn khi đang chờ qua giờ mở: hủy cả lượt đọc đang xếp, bỏ phản hồi cũ', async () => {
  vi.useFakeTimers({ now: Date.parse(event.startsAt) - 1_000 });
  const old = defer();
  api.mockResolvedValueOnce({ events: [waiting] }).mockReturnValueOnce(old.promise).mockResolvedValueOnce(opened);
  const first = render(<PrivateEventsPanel />);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' }));
  act(() => vi.advanceTimersByTime(1_300));
  first.unmount();
  expect(api.mock.calls[1][1]?.signal?.aborted).toBe(true);
  await act(async () => { render(<PrivateEventsPanel />); });
  await act(async () => { old.resolve({ events: [waiting] }); });
  expect(screen.getByText('xin chào')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(3);
});

it('qua giờ chốt và mở lại thẻ nhiều lần: một lần đọc tiếp, không hiện điểm trả về muộn sau khi mất quyền', async () => {
  vi.useFakeTimers({ now: Date.parse(event.endsAt) - 1_000 });
  const old = defer(), fresh = defer();
  api.mockResolvedValueOnce({ events: [{ ...event, state: 'submitted' }] })
    .mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  await act(async () => { render(<PrivateEventsPanel />); });
  fireEvent.click(screen.getByRole('button', { name: 'Cập nhật' }));
  act(() => {
    vi.advanceTimersByTime(1_300);
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(api).toHaveBeenCalledTimes(2);
  await act(async () => { old.resolve({ events: [{ ...event, state: 'finalized', standings: [] }] }); });
  expect(screen.queryByText('Bảng điểm nhóm')).toBeNull();
  await act(async () => { fresh.resolve({ events: [] }); });
  expect(screen.queryByRole('region')).toBeNull();
  expect(api).toHaveBeenCalledTimes(3);
});

it('đăng ký một sự kiện khác không nuốt giờ mở đề của lượt đang chờ', async () => {
  vi.useFakeTimers({ now: Date.parse(event.startsAt) - 1_000 });
  const later = { ...event, id: 'two', title: 'Bài sau', startsAt: '2099-01-01T00:15:00Z' };
  const join = defer();
  api.mockResolvedValueOnce({ events: [waiting, { ...later, state: 'invited' }] })
    .mockReturnValueOnce(join.promise)
    .mockResolvedValueOnce({ events: [...opened.events, { ...later, state: 'waiting' }] });
  await act(async () => { render(<PrivateEventsPanel />); });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Tham gia' }));
  act(() => vi.advanceTimersByTime(1_050));
  await act(async () => { join.resolve({ ...later, state: 'waiting' }); });
  expect(screen.getByText('xin chào')).toBeTruthy();
  expect(api.mock.calls.map(([url]) => url)).toEqual(['/v1/private-events', '/v1/private-events/two', '/v1/private-events']);
});

it('bảng điểm đang mở: người rút biến mất, tắt cổng thì xóa và ngừng đọc', async () => {
  vi.useFakeTimers({ now: Date.parse(event.endsAt) + 1_000 });
  const result = { ...event, state: 'finalized', standings: [{ alias: '1b222222', score: 5, rank: 1, mine: false }] };
  api.mockResolvedValueOnce({ events: [result] })
    .mockResolvedValueOnce({ events: [{ ...result, standings: [] }] }).mockRejectedValueOnce({ status: 404 });
  await act(async () => { render(<PrivateEventsPanel />); });
  expect(screen.getByText(/1b222222/)).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(screen.queryByText(/1b222222/)).toBeNull();
  expect(screen.getByText('Bảng điểm nhóm')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(screen.queryByRole('region')).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  expect(api).toHaveBeenCalledTimes(3);
  expect(api.mock.calls.every(([, opts]) => !opts?.body)).toBe(true);
});

it('ẩn thẻ lúc đang tải thì bỏ bảng về muộn; hiện lại mới xác minh', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  try {
    const old = defer();
    api.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ events: [] });
    render(<PrivateEventsPanel />);
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => { old.resolve({ events: [{ ...event, state: 'finalized', standings: [] }] }); });
    expect(screen.queryByRole('region')).toBeNull();
    expect(api).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('region')).toBeNull();
  } finally {
    hidden.mockRestore();
  }
});
