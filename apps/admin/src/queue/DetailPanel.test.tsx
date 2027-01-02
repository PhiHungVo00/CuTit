import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AdminFeedbackDetail } from '@vietlearning/contracts/api';
import { I18nProvider } from '../i18n.js';
import { DetailPanel } from './DetailPanel.js';

afterEach(cleanup);

const detail: AdminFeedbackDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'bug',
  body: 'Bị lỗi khi bấm nút gửi hai lần.',
  status: 'received',
  createdAt: '2026-12-20T01:00:00.000Z',
  doneAt: null,
  context: {
    appVersion: '1.2.0',
    build: '1002000',
    platform: 'android',
    osVersion: 'Android 15',
    locale: 'vi',
    route: '/hoc',
    recentRoutes: ['/']
  },
  userIdShort: 'abcd1234',
  accountPendingDeletion: false,
  files: [
    { id: '22222222-2222-4222-8222-222222222222', media: 'image', contentType: 'image/png', bytes: 1024, durationMs: null, purged: false },
    { id: '33333333-3333-4333-8333-333333333333', media: 'video', contentType: 'video/mp4', bytes: 2048, durationMs: 3000, purged: true }
  ],
  events: []
};

it('chỉ owner thấy nút xóa góp ý và xác nhận trước khi gọi API', async () => {
  const client = {
    detail: vi.fn().mockResolvedValue(detail),
    fileUrl: vi.fn().mockResolvedValue({ url: 'https://example.test/file.png', expiresAt: '2026-12-20T01:05:00.000Z' }),
    setStatus: vi.fn(),
    deleteFeedback: vi.fn().mockResolvedValue({ id: detail.id, deleted: true, filesQueued: 1 })
  } as unknown as AdminClient;
  const onDeleted = vi.fn();

  const { unmount } = render(
    <I18nProvider initial="vi">
      <DetailPanel client={client} id={detail.id} roles={['support']} onUpdated={vi.fn()} onDeleted={onDeleted} />
    </I18nProvider>
  );
  await screen.findByText('Chi tiết góp ý');
  expect(screen.queryByRole('button', { name: 'Xóa góp ý' })).toBeNull();
  unmount();

  render(
    <I18nProvider initial="vi">
      <DetailPanel client={client} id={detail.id} roles={['owner']} onUpdated={vi.fn()} onDeleted={onDeleted} />
    </I18nProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Xóa góp ý' }));
  expect(client.deleteFeedback).not.toHaveBeenCalled();
  const dialog = screen.getByRole('dialog', { name: 'Xóa góp ý?' });
  expect(within(dialog).getByText('Xóa góp ý?')).toBeTruthy();
  expect(within(dialog).getByText('Sẽ dọn 1 tệp đính kèm.')).toBeTruthy();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa góp ý' }));
  await waitFor(() => expect(client.deleteFeedback).toHaveBeenCalledWith(detail.id));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(detail.id));
});
