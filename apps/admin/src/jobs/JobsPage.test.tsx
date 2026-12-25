import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AdminContentJobItem } from '@vietlearning/contracts/api';
import { I18nProvider } from '../i18n.js';
import { JobsPage } from './JobsPage.js';

afterEach(cleanup);

const job = (over: Partial<AdminContentJobItem> = {}): AdminContentJobItem => ({
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'import',
  status: 'failed',
  format: 'csv',
  error: 'invalid_csv',
  createdByShort: 'abcd1234',
  createdAt: '2026-12-20T01:00:00.000Z',
  updatedAt: '2026-12-20T01:02:00.000Z',
  ...over
});

describe('JobsPage', () => {
  it('hiển thị loại, trạng thái, lỗi rút gọn, thời gian và chỉ đọc', async () => {
    const contentJobs = vi.fn(async () => ({
      items: [
        job(),
        job({
          id: '22222222-2222-4222-8222-222222222222',
          kind: 'tts',
          status: 'ready',
          format: null,
          error: null,
          createdByShort: null,
          updatedAt: '2026-12-20T01:00:00.000Z'
        })
      ],
      nextCursor: null
    }));
    render(
      <I18nProvider initial="vi">
        <JobsPage client={{ contentJobs } as unknown as AdminClient} />
      </I18nProvider>
    );

    expect(await screen.findByText('invalid_csv')).toBeTruthy();
    expect(screen.getByText('CSV')).toBeTruthy();
    expect(screen.getByText('abcd1234')).toBeTruthy();
    expect(screen.getAllByText('Sinh âm thanh').length).toBeGreaterThan(0);
    // Chỉ đọc: không có nút tạo, sửa, xóa hay chạy lại
    expect(screen.queryByRole('button', { name: /Xóa|Sửa|Chạy lại|Hủy/ })).toBeNull();
  });

  it('lọc theo loại và trạng thái, tải thêm lỗi giữ danh sách và thử lại đúng cursor', async () => {
    const contentJobs = vi.fn()
      .mockResolvedValueOnce({ items: [job()], nextCursor: 'c2' })
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({
        items: [job({ id: '33333333-3333-4333-8333-333333333333', status: 'accepted', error: null })],
        nextCursor: null
      })
      .mockResolvedValue({ items: [], nextCursor: null });

    render(
      <I18nProvider initial="vi">
        <JobsPage client={{ contentJobs } as unknown as AdminClient} />
      </I18nProvider>
    );

    await screen.findByText('invalid_csv');
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }));
    await screen.findByRole('alert');
    expect(screen.getByText('invalid_csv')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đã nhận vào nháp')).toBeTruthy();
    expect(contentJobs).toHaveBeenCalledWith({ kind: undefined, status: undefined, cursor: 'c2' });

    fireEvent.change(screen.getByLabelText('Loại'), { target: { value: 'tts' } });
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'failed' } });
    await waitFor(() => expect(contentJobs).toHaveBeenLastCalledWith({ kind: 'tts', status: 'failed', cursor: undefined }));
    expect(await screen.findByText('Không có việc nền nào khớp bộ lọc.')).toBeTruthy();
  });
});
