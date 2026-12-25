import { AdminRequestError } from '@vietlearning/api-client/admin';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PrivateEventsPage } from './PrivateEventsPage';

afterEach(cleanup);
const event = {
  id: 'one', state: 'approved', title: 'Buổi học', mine: false, version: 3,
  startsAt: '2099-12-15T01:00:00Z', endsAt: '2099-12-15T02:00:00Z',
  questions: [{ prompt: 'cá', options: ['fish', 'apple', 'dog', 'sky'], correct: 0 }]
};
const view = (canReview: boolean, mine: boolean) => {
  const api = {
    privateEvents: vi.fn().mockResolvedValue({ events: [{ ...event, mine }], version: 3 }),
    createPrivateEvent: vi.fn(), reviewPrivateEvent: vi.fn().mockResolvedValue({})
  };
  render(<PrivateEventsPage client={api} canReview={canReview} />);
  return api;
};
it.each([[false, false], [true, true]])('không cho phát hành khi thiếu quyền hoặc tự soạn (%s/%s)', async (review, mine) => {
  view(review, mine);
  await screen.findByText('Buổi học');
  expect(screen.queryByRole('button', { name: 'Phát hành cho mọi nhóm' })).toBeNull();
});
it('chỉ gửi sau khi người duyệt xác nhận; xem được đáp án trên bản xem trước quản trị', async () => {
  const api = view(true, false);
  fireEvent.click(await screen.findByText('Xem đề và đáp án'));
  expect(screen.getByText('✓ fish')).toBeTruthy();
  fireEvent.click(screen.getByText('Phát hành cho mọi nhóm'));
  expect(api.reviewPrivateEvent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Xác nhận phát hành'));
  await waitFor(() => expect(api.reviewPrivateEvent).toHaveBeenCalledWith('one', 'publish'));
});

it.each([401, 403, 404, 409, 503])('không giữ đề cũ sau khi thao tác bị từ chối (%i)', async (status) => {
  const api = view(true, false);
  await screen.findByText('Buổi học');
  const error = new AdminRequestError(status === 503 ? 'disabled' : 'not-found', 'unavailable', status);
  api.reviewPrivateEvent.mockRejectedValueOnce(error);
  api.privateEvents.mockRejectedValueOnce(error);
  fireEvent.click(screen.getByText('Phát hành cho mọi nhóm'));
  fireEvent.click(screen.getByText('Xác nhận phát hành'));
  await screen.findByRole('alert');
  expect(screen.queryByText('Buổi học')).toBeNull();
  expect(screen.queryByText('Xem đề và đáp án')).toBeNull();
  expect(api.reviewPrivateEvent).toHaveBeenCalledTimes(1);
  expect(api.privateEvents).toHaveBeenCalledTimes(2);
});
