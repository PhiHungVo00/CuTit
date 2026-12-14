import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { request } from '@vietlearning/api-client';
import { learnerStore } from '@vietlearning/state';
import PrivateEventsPanel from './PrivateEventsPanel';

vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const event = { id: 'one', title: 'Ôn từ', startsAt: '2099-01-01T00:00:00Z', endsAt: '2099-01-01T01:00:00Z', version: 1 };
beforeEach(() => {
  api.mockReset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => { cleanup(); learnerStore.getState().reset(); });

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
