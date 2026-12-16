import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import type { PairState } from '@vietlearning/contracts/api/diligence';
import { DiligenceRow } from './DiligencePanel';

const friend = { id: 'friend', displayName: 'Mai' };
const active: PairState = { mode: 'active', revision: 'A', days: 0, selfToday: true, peerToday: false };
beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => { cleanup(); learnerStore.getState().reset(); vi.restoreAllMocks(); });
const open = (state: PairState) => {
  const source = { read: vi.fn(async () => state), change: vi.fn(async (): Promise<PairState> => null) };
  return { source, ...render(<DiligenceRow friend={friend} source={source} />) };
};

it('lời mời tới không lộ tình trạng học; khi chấp nhận mới thấy trạng thái của cặp', async () => {
  const { source } = open({ mode: 'incoming', revision: 'invite' });
  source.change.mockResolvedValue(active);
  expect(screen.queryByText('Hôm nay: Bạn đã học')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Đồng ý' }));
  expect(await screen.findByText('0 ngày cùng học')).toBeTruthy();
  expect(screen.getByText('Hôm nay: Bạn đã học')).toBeTruthy();
  expect(source.change).toHaveBeenCalledWith('accept', 'invite', expect.any(AbortSignal));
});

it('đếm ngày của cả hai chứ không xếp hai người, tiếng Anh và tên vẫn hiện', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  open({ ...active, days: 1, peerToday: true });
  expect(await screen.findByText('1 shared day')).toBeTruthy();
  expect(screen.getByText('Today: Both studied')).toBeTruthy();
  expect(screen.getByText('Mai')).toBeTruthy();
  expect(screen.queryByText(/#1/)).toBeNull();
});

it('dừng và xóa chỉ sau khi xác nhận, không giữ ngày/ảnh chờ máy chủ', async () => {
  const { source } = open(active);
  await screen.findByText('0 ngày cùng học');
  fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn chuỗi với Mai' }));
  expect(source.change).not.toHaveBeenCalled();
  const keep = screen.getByRole('button', { name: 'Giữ chuỗi' });
  expect(document.activeElement).toBe(keep);
  fireEvent.keyDown(keep, { key: 'Escape' });
  const menu = screen.getByRole('button', { name: 'Tùy chọn chuỗi với Mai' });
  expect(document.activeElement).toBe(menu);
  expect(screen.queryByRole('button', { name: 'Dừng và xóa chuỗi' })).toBeNull();
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole('button', { name: 'Dừng và xóa chuỗi' }));
  expect(screen.queryByText('0 ngày cùng học')).toBeNull();
  expect(source.change).toHaveBeenCalledWith('end', 'A', expect.any(AbortSignal));
});

it('mất mạng ẩn ngay, không nhận phản hồi cũ sau khi chuyển cặp', async () => {
  let resolve!: (state: PairState) => void;
  const source = { read: () => new Promise<PairState>(r => { resolve = r; }), change: vi.fn() };
  const r = render(<DiligenceRow key="old" source={source} friend={friend} />);
  r.rerender(<DiligenceRow key="new" source={{ read: async () => active, change: vi.fn() }} friend={{ ...friend, displayName: 'Tú' }} />);
  await act(async () => resolve(active));
  expect(await screen.findByText('Tú')).toBeTruthy();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  expect(screen.queryByText('Tú')).toBeNull();
  expect(screen.queryByText('Hôm nay: Bạn đã học')).toBeNull();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expect(await screen.findByText('Tú')).toBeTruthy();
});

it('chế độ tắt không lộ hôm nay hoặc ảnh, vẫn rút được', async () => {
  const { source } = open({ mode: 'closed', revision: 'B' });
  expect(await screen.findByText('Tạm dừng hiển thị')).toBeTruthy();
  expect(screen.queryByTestId('paired-streak-days')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn chuỗi với Mai' }));
  fireEvent.click(screen.getByRole('button', { name: 'Dừng và xóa chuỗi' }));
  expect(source.change).toHaveBeenCalledWith('end', 'B', expect.any(AbortSignal));
});
