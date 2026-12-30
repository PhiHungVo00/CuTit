import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { AdminManagedEvent } from '@vietlearning/contracts/api/private-event';
import { I18nProvider } from '../i18n';
import { PrivateEventControls } from './PrivateEventControls';

function view(changes: Partial<AdminManagedEvent>, canReview = false, lang: 'vi' | 'en' = 'vi') {
  const event: AdminManagedEvent = {
    id: 'event', title: 'Tiếng Việt', state: 'draft', mine: true, version: 1,
    startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    endsAt: new Date(Date.now() + 7_200_000).toISOString(),
    questions: [], participation: { registered: 0, completed: 0 }, rejectionReason: null,
    ...changes
  };
  const client = {
    updatePrivateEventDraft: vi.fn().mockResolvedValue(event),
    rejectPrivateEvent: vi.fn().mockResolvedValue(event),
    cancelPrivateEvent: vi.fn().mockResolvedValue({
      id: event.id,
      state: 'cancelled' as const,
      cancelledAt: new Date().toISOString(),
      cancelledReason: 'Lỗi'
    })
  };
  render(<I18nProvider initial={lang}>
    <PrivateEventControls event={event} canReview={canReview} client={client} working={false} run={async (change) => { await change(); }} />
  </I18nProvider>);
  return { client, event };
}

it('tác giả thấy lý do và sửa được tên, giữ nguyên lịch nếu không đổi', async () => {
  const { client, event } = view({ rejectionReason: 'Đổi tên' });
  expect(screen.getByText(/Đổi tên/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sửa bản nháp' }));
  fireEvent.change(screen.getByLabelText('Tên sự kiện'), { target: { value: 'Tên mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  await waitFor(() => expect(client.updatePrivateEventDraft).toHaveBeenCalledWith(event.id, {
    title: 'Tên mới', startsAt: event.startsAt, endsAt: event.endsAt
  }));
});

it.each([[true, true], [false, false]])('ẩn nút từ chối khi là tác giả hoặc thiếu quyền (%s/%s)', (mine, canReview) => {
  view({ state: 'pending', mine }, canReview);
  expect(screen.queryByRole('button', { name: 'Từ chối duyệt' })).toBeNull();
});

it('reviewer phải nhập lý do để trả sự kiện về bản nháp', async () => {
  const { client, event } = view({ state: 'pending', mine: false }, true);
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối duyệt' }));
  const reason = screen.getByLabelText('Lý do từ chối');
  fireEvent.change(reason, { target: { value: '   ' } });
  const confirm = screen.getByRole('button', { name: 'Trả về bản nháp' });
  fireEvent.click(confirm);
  expect(screen.getByRole('alert').textContent).toMatch(/Nhập lý do/);
  expect(client.rejectPrivateEvent).not.toHaveBeenCalled();
  fireEvent.change(reason, { target: { value: '  Chỉnh lịch  ' } });
  fireEvent.click(confirm);
  await waitFor(() => expect(client.rejectPrivateEvent).toHaveBeenCalledWith(event.id, { reason: 'Chỉnh lịch' }));
});

it('hiển thị số liệu gộp của sự kiện đang diễn ra bằng tiếng Anh', () => {
  view({ state: 'live', participation: { registered: 12, completed: 5 } }, false, 'en');
  expect(screen.getByText('Registered 12 · Completed 5')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('reviewer hủy sự kiện đã lên lịch hoặc đang diễn ra kèm lý do', async () => {
  const { client, event } = view({ state: 'live', participation: { registered: 12, completed: 5 } }, true);
  fireEvent.click(screen.getByRole('button', { name: 'Hủy sự kiện' }));
  const reason = screen.getByLabelText('Lý do hủy sự kiện');
  fireEvent.change(reason, { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));
  expect(client.cancelPrivateEvent).not.toHaveBeenCalled();
  fireEvent.change(reason, { target: { value: '  Lỗi câu hỏi  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));
  await waitFor(() => expect(client.cancelPrivateEvent).toHaveBeenCalledWith(event.id, { reason: 'Lỗi câu hỏi' }));
});

it('hiển thị trạng thái đã hủy kèm lý do', () => {
  view({ state: 'cancelled', cancelledReason: 'Bảo trì hệ thống', cancelledAt: new Date().toISOString() }, true);
  expect(screen.getByText(/Đã hủy sự kiện/)).toBeTruthy();
  expect(screen.getByText(/Bảo trì hệ thống/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
