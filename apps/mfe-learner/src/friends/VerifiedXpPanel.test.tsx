import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { VerifiedXpPanel as DiligencePanel, type DiligenceView } from './VerifiedXpPanel';

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
  vi.restoreAllMocks();
});

const pair = {
  state: 'pair',
  self: { name: 'Trang', verifiedLessonXp: 25, verifiedLessonDays: 1 },
  peer: { name: 'Minh', verifiedLessonXp: 15, verifiedLessonDays: 5 }
} as const;

it('ẩn mặc định, không đọc khi thiếu phiên và không hiện khi không có quyền', async () => {
  const source = { read: vi.fn(async () => null), choose: vi.fn() };
  const { container, rerender } = render(<DiligencePanel />);
  expect(container.textContent).toBe('');
  rerender(<DiligencePanel source={source} />);
  expect(source.read).not.toHaveBeenCalled();
  rerender(<DiligencePanel source={source} session="A" />);
  await waitFor(() => expect(container.textContent).toBe(''));
  expect(source.read).toHaveBeenCalledTimes(1);
  expect(source.choose).not.toHaveBeenCalled();
});

it('bật riêng, đổi chỉ số theo từng cặp, tắt và xóa dữ liệu khỏi màn', async () => {
  let enabled = false;
  const source = {
    read: async (): Promise<DiligenceView> => enabled ? pair : { state: 'off' },
    choose: vi.fn(async (value: boolean) => { enabled = value; })
  };
  render(<DiligencePanel session="A" source={source} />);
  fireEvent.click(await screen.findByText('Tham gia cùng bạn bè'));
  expect(await screen.findByText('25 XP')).toBeTruthy();
  expect(screen.getAllByRole('listitem')[0].textContent).toContain('Trang');
  fireEvent.click(screen.getByText('Chuỗi đã xác minh'));
  expect(screen.getAllByRole('listitem')[0].textContent).toContain('Minh');
  expect(screen.getByText('5 ngày')).toBeTruthy();
  fireEvent.click(screen.getByText('Ngừng chia sẻ'));
  expect(await screen.findByText('Tham gia cùng bạn bè')).toBeTruthy();
  expect(screen.queryByText('Minh')).toBeNull();
  expect(source.choose.mock.calls.map(c => c[0])).toEqual([true, false]);
});

it('giữ đồng hạng theo từng chỉ số và số ít tiếng Anh', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  const tied = { ...pair, peer: { ...pair.peer, verifiedLessonXp: 25 } };
  render(<DiligencePanel session="A" source={{ read: async () => tied, choose: vi.fn() }} />);
  expect(await screen.findAllByText('#1')).toHaveLength(2);
  fireEvent.click(screen.getByText('Verified streak'));
  expect(screen.getByText('1 day')).toBeTruthy();
  expect(screen.getByText('5 days')).toBeTruthy();
  expect(screen.getByText('#2')).toBeTruthy();
});

it('không xếp hạng khi chưa có bạn đủ điều kiện, vẫn cho ngừng chia sẻ', async () => {
  render(<DiligencePanel session="A" source={{ read: async () => ({ state: 'alone' }), choose: vi.fn() }} />);
  expect(await screen.findByText('Ngừng chia sẻ')).toBeTruthy();
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByText('XP đã xác minh')).toBeNull();
});

it('xóa bảng khi mất mạng và đọc lại quyền trước khi hiện', async () => {
  let available = true;
  const source = { read: async () => available ? pair : null, choose: vi.fn() };
  render(<DiligencePanel session="A" source={source} />);
  await screen.findByText('25 XP');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  expect(screen.queryByText('25 XP')).toBeNull();
  expect(screen.getByText(/Cần có mạng/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  available = false;
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
});

it('không hiện lại kết quả muộn của phiên cũ sau khi đổi tài khoản', async () => {
  let finish!: (b: DiligenceView) => void;
  const source = { read: () => new Promise<DiligenceView>(r => { finish = r; }), choose: vi.fn() };
  const { rerender } = render(<DiligencePanel session="A" source={source} />);
  rerender(<DiligencePanel session="B" source={{ read: async () => ({ state: 'off' }), choose: vi.fn() }} />);
  await screen.findByText('Tham gia cùng bạn bè');
  await act(async () => finish(pair));
  expect(screen.queryByText('Minh')).toBeNull();
});

it('không tự bật lại khi yêu cầu tắt thất bại; thử lại chỉ đọc', async () => {
  const source = { read: vi.fn(async () => pair), choose: vi.fn(async () => { throw new Error('offline'); }) };
  render(<DiligencePanel session="A" source={source} />);
  fireEvent.click(await screen.findByText('Ngừng chia sẻ'));
  expect(screen.queryByText('Minh')).toBeNull();
  fireEvent.click(await screen.findByText('Thử lại'));
  await screen.findByText('Minh');
  expect(source.choose).toHaveBeenCalledTimes(1);
  expect(source.read).toHaveBeenCalledTimes(2);
});
