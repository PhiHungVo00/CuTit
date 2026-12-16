import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import type { PairState } from '@vietlearning/contracts/api/diligence';
import { DiligencePanel } from './DiligencePanel';

const friend = { id: 'friend', displayName: 'Mai' };
const active: PairState = { mode: 'active', revision: 'A', days: 0, selfToday: true, peerToday: false };
beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => { cleanup(); learnerStore.getState().reset(); vi.restoreAllMocks(); });
const open = (state: PairState) => {
  const source = { read: vi.fn(async () => state), change: vi.fn(async (): Promise<PairState> => null) };
  return { source, ...render(<DiligencePanel name="Lan" friend={friend} source={source} />) };
};

it('lời mời tới không lộ tình trạng học; khi chấp nhận mới thấy trạng thái của cặp', async () => {
  const { source } = open({ mode: 'incoming', revision: 'invite' });
  source.change.mockResolvedValue(active);
  expect(screen.queryByText('Đã xác nhận hôm nay')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Đồng ý' }));
  expect(await screen.findByText('0 ngày cùng học')).toBeTruthy();
  expect(screen.getByText('Đã xác nhận hôm nay')).toBeTruthy();
  expect(screen.getByText('Chưa xác nhận hôm nay')).toBeTruthy();
  expect(source.change).toHaveBeenCalledWith('accept', 'invite', expect.any(AbortSignal));
});

it('đếm ngày của cả hai chứ không xếp hai người, tiếng Anh và tên vẫn hiện', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  open({ ...active, days: 1, peerToday: true });
  const section = await screen.findByRole('region', { name: 'Friend Streak' });
  expect(await within(section).findByText('1 shared day')).toBeTruthy();
  expect(within(section).getAllByText('Verified today')).toHaveLength(2);
  expect(within(section).getByText('Lan')).toBeTruthy();
  expect(within(section).getByText('Mai')).toBeTruthy();
  expect(within(section).queryByText(/#1/)).toBeNull();
});

it('dừng và xóa chỉ sau khi xác nhận, không giữ ngày/ảnh chờ máy chủ', async () => {
  const { source } = open(active);
  await screen.findByText('0 ngày cùng học');
  fireEvent.click(screen.getByRole('button', { name: 'Dừng chuỗi chung' }));
  expect(source.change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Dừng và xóa chuỗi' }));
  expect(screen.queryByText('0 ngày cùng học')).toBeNull();
  expect(source.change).toHaveBeenCalledWith('end', 'A', expect.any(AbortSignal));
});

it('mất mạng ẩn ngay, không nhận phản hồi cũ sau khi chuyển cặp', async () => {
  let resolve!: (state: PairState) => void;
  const source = { read: () => new Promise<PairState>(r => { resolve = r; }), change: vi.fn() };
  const r = render(<DiligencePanel key="old" source={source} friend={friend} name="Lan" />);
  r.rerender(<DiligencePanel key="new" source={{ read: async () => active, change: vi.fn() }} friend={{ ...friend, displayName: 'Tú' }} name="Lan" />);
  await act(async () => resolve(active));
  expect(await screen.findByText('Tú')).toBeTruthy();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  expect(screen.queryByText('Tú')).toBeNull();
  expect(screen.queryByText('Đã xác nhận hôm nay')).toBeNull();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expect(await screen.findByText('Tú')).toBeTruthy();
});
