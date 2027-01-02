import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { BroadcastItem, BroadcastPreviewResponse } from '@vietlearning/contracts/api/broadcasts';
import { I18nProvider } from '../i18n';
import { BroadcastsPage } from './BroadcastsPage';

const draft: BroadcastItem = {
  id: '11111111-1111-1111-1111-111111111111',
  status: 'draft',
  titleVi: 'Tin thử',
  bodyVi: 'Nội dung thử tiếng Việt',
  titleEn: 'Test news',
  bodyEn: 'Test message in English',
  targetPath: '/',
  localeFilter: 'all',
  scheduledAt: null,
  confirmedAt: null,
  startedAt: null,
  sentAt: null,
  cancelledAt: null,
  hiddenAt: null,
  previewedAt: null,
  targetCount: 0,
  sentCount: 0,
  failedCount: 0,
  invalidTokenCount: 0,
  skippedCount: 0,
  createdAt: '2026-12-26T00:00:00.000Z',
  updatedAt: '2026-12-26T00:00:00.000Z'
};

const previewRes: BroadcastPreviewResponse = {
  broadcast: { ...draft, previewedAt: '2026-12-26T00:01:00.000Z' },
  audienceEstimate: 5,
  byLocale: { vi: 3, en: 2 },
  preview: {
    vi: { title: draft.titleVi, body: draft.bodyVi, path: '/' },
    en: { title: draft.titleEn, body: draft.bodyEn, path: '/' }
  }
};

it('hiện số liệu gộp, tạo nháp → xem trước → xác nhận kèm TOTP 6 số và hủy chiến dịch', async () => {
  const scheduled: BroadcastItem = { ...draft, status: 'scheduled', scheduledAt: '2026-12-27T01:00:00.000Z', targetCount: 5 };
  const client = {
    broadcasts: vi.fn().mockResolvedValue({
      items: [scheduled],
      stats: {
        providerReady: true,
        pushEnabled: true,
        broadcastEnabled: true,
        minAppBuild: 0,
        optedInDevices: { total: 5, vi: 3, en: 2 },
        sentLast24h: 0,
        maxPerDay: 1,
        lastSentAt: null
      }
    }),
    createBroadcast: vi.fn().mockResolvedValue(draft),
    updateBroadcast: vi.fn().mockResolvedValue(draft),
    previewBroadcast: vi.fn().mockResolvedValue(previewRes),
    confirmBroadcast: vi.fn().mockResolvedValue(scheduled),
    cancelBroadcast: vi.fn().mockResolvedValue({ ...scheduled, status: 'cancelled' }),
    deleteBroadcast: vi.fn().mockResolvedValue({ id: draft.id, deleted: true }),
    setBroadcastVisibility: vi.fn().mockResolvedValue(scheduled)
  };

  render(
    <I18nProvider initial="vi">
      <BroadcastsPage client={client} />
    </I18nProvider>
  );

  await waitFor(() => expect(screen.getByText(/5 \(3 \/ 2\)/)).toBeTruthy());

  // Hủy chiến dịch đã lên lịch (qua hộp xác nhận)
  fireEvent.click(screen.getByRole('button', { name: 'Hủy chiến dịch' }));
  expect(client.cancelBroadcast).not.toHaveBeenCalled();
  expect(screen.getByText('Hủy chiến dịch này?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));
  await waitFor(() => expect(client.cancelBroadcast).toHaveBeenCalledWith(scheduled.id));

  // Soạn nháp mới
  fireEvent.change(screen.getByLabelText(/Tiêu đề tiếng Việt/), { target: { value: 'Tin thử' } });
  fireEvent.change(screen.getByLabelText(/Nội dung tiếng Việt/), { target: { value: 'Nội dung thử tiếng Việt' } });
  fireEvent.change(screen.getByLabelText(/Tiêu đề tiếng Anh/), { target: { value: 'Test news' } });
  fireEvent.change(screen.getByLabelText(/Nội dung tiếng Anh/), { target: { value: 'Test message in English' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  await waitFor(() => expect(client.createBroadcast).toHaveBeenCalled());

  // Xem trước
  fireEvent.click(screen.getAllByRole('button', { name: 'Xem trước' })[0]);
  await waitFor(() => expect(client.previewBroadcast).toHaveBeenCalledWith(draft.id));

  // Mở hộp thoại xác nhận, bắt buộc TOTP 6 số
  fireEvent.click(screen.getByRole('button', { name: /Xác nhận gửi/ }));
  const totp = screen.getByLabelText(/Mã xác thực 6 số/);
  fireEvent.change(totp, { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận gửi ngay' }));
  expect(screen.getByText(/đúng 6 chữ số/)).toBeTruthy();
  expect(client.confirmBroadcast).not.toHaveBeenCalled();

  fireEvent.change(totp, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận gửi ngay' }));
  await waitFor(() =>
    expect(client.confirmBroadcast).toHaveBeenCalledWith(draft.id, {
      mode: 'now',
      expectedCount: 5,
      code: '123456'
    })
  );
});

it('bản tin đã gửi: bấm Ẩn khỏi hộp thư và Hiện lại', async () => {
  const sent: BroadcastItem = {
    ...draft,
    id: '22222222-2222-2222-2222-222222222222',
    status: 'sent',
    sentAt: '2026-12-27T01:00:00.000Z',
    sentCount: 2,
    hiddenAt: null
  };
  const hidden: BroadcastItem = { ...sent, hiddenAt: '2026-12-27T02:00:00.000Z' };
  const stats = {
    providerReady: true,
    pushEnabled: true,
    broadcastEnabled: true,
    minAppBuild: 0,
    optedInDevices: { total: 5, vi: 3, en: 2 },
    sentLast24h: 0,
    maxPerDay: 1,
    lastSentAt: sent.sentAt
  };
  const client = {
    broadcasts: vi.fn()
      .mockResolvedValueOnce({ items: [sent], stats })
      .mockResolvedValueOnce({ items: [hidden], stats })
      .mockResolvedValueOnce({ items: [sent], stats }),
    createBroadcast: vi.fn(),
    updateBroadcast: vi.fn(),
    previewBroadcast: vi.fn(),
    confirmBroadcast: vi.fn(),
    cancelBroadcast: vi.fn(),
    setBroadcastVisibility: vi.fn()
      .mockResolvedValueOnce(hidden)
      .mockResolvedValueOnce(sent)
  };

  render(
    <I18nProvider initial="vi">
      <BroadcastsPage client={client} />
    </I18nProvider>
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Ẩn khỏi hộp thư' }));
  await waitFor(() => expect(client.setBroadcastVisibility).toHaveBeenCalledWith(sent.id, { hidden: true }));
  expect(await screen.findByText(/Đã ẩn khỏi hộp thư/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Hiện lại' }));
  await waitFor(() => expect(client.setBroadcastVisibility).toHaveBeenCalledWith(sent.id, { hidden: false }));
  expect(await screen.findByRole('button', { name: 'Ẩn khỏi hộp thư' })).toBeTruthy();
});

it('xóa bản nháp thông báo đẩy qua hộp xác nhận', async () => {
  const stats = {
    providerReady: true,
    pushEnabled: true,
    broadcastEnabled: true,
    minAppBuild: 0,
    optedInDevices: { total: 5, vi: 3, en: 2 },
    sentLast24h: 0,
    maxPerDay: 1,
    lastSentAt: null
  };
  const client = {
    broadcasts: vi.fn()
      .mockResolvedValueOnce({ items: [draft], stats })
      .mockResolvedValueOnce({ items: [], stats }),
    createBroadcast: vi.fn(),
    updateBroadcast: vi.fn(),
    previewBroadcast: vi.fn(),
    confirmBroadcast: vi.fn(),
    cancelBroadcast: vi.fn(),
    deleteBroadcast: vi.fn().mockResolvedValue({ id: draft.id, deleted: true }),
    setBroadcastVisibility: vi.fn()
  };

  render(
    <I18nProvider initial="vi">
      <BroadcastsPage client={client} />
    </I18nProvider>
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Xóa bản nháp' }));
  expect(client.deleteBroadcast).not.toHaveBeenCalled();
  const dialog = screen.getByRole('dialog', { name: 'Xóa bản nháp thông báo?' });
  expect(within(dialog).getByText('Xóa bản nháp thông báo?')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa bản nháp' }));
  await waitFor(() => expect(client.deleteBroadcast).toHaveBeenCalledWith(draft.id));
  expect(await screen.findByText('Đã xóa bản nháp thông báo.')).toBeTruthy();
});
