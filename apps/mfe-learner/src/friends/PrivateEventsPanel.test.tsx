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

it.each([
  ['vi', 17, 21, '17/12 · 20:00 → 21:00', 'Bắt đầu', 'Kết thúc'],
  ['en', 18, 0, '12/17 · 20:00 → 12/18 · 00:00', 'Starts', 'Ends']
] as const)('lịch %s hiển thị đến phút và đọc được hai mốc', async (lang, endDay, hour, label, begin, end) => {
  learnerStore.getState().setPreferences({ uiLanguage: lang });
  const startsAt = new Date(2099, 11, 17, 20, 0, 29).toISOString();
  const endsAt = new Date(2099, 11, endDay, hour, 0, 39).toISOString();
  api.mockResolvedValueOnce({ events: [{ ...event, startsAt, endsAt, state: 'waiting' }] });
  const view = render(<PrivateEventsPanel />);
  await screen.findByRole('status');
  const times = [...view.container.querySelectorAll('time')];
  expect(times.map(time => time.dateTime)).toEqual([startsAt, endsAt]);
  expect(times.map(time => time.querySelector('.sr-only')?.textContent?.trim())).toEqual([begin, end]);
  const schedule = times[0].parentElement!.cloneNode(true) as HTMLElement;
  schedule.querySelectorAll('.sr-only').forEach(node => node.remove());
  expect(schedule.textContent).toBe(label);
});

it('tắt chia sẻ vẫn có danh sách theo thứ tự máy chủ và đánh dấu dòng của mình', async () => {
  api.mockResolvedValueOnce({ events: [{ ...event, state: 'finalized', standings: [
    { alias: 'a', rank: 1, score: 5, mine: false },
    { alias: 'b', rank: 2, score: 4, mine: false },
    { alias: 'c', rank: 2, score: 4, mine: true },
    { alias: 'd', rank: 4, score: 3, mine: false }
  ] }] });
  render(<PrivateEventsPanel />);
  const list = await screen.findByRole('list', { name: 'Bảng điểm nhóm' });
  expect(list.tagName).toBe('OL');
  const rows = screen.getAllByRole('listitem');
  expect(rows.map(row => row.getAttribute('value'))).toEqual(['1', '2', '2', '4']);
  expect(rows.map(row => row.querySelector('bdi')?.textContent)).toEqual(['Bạn chơi a', 'Bạn chơi b', 'Bạn', 'Bạn chơi d']);
  expect(rows[2].getAttribute('aria-current')).toBe('true');
  expect(list.querySelector('img')).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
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
