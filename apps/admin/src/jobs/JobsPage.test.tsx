import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { CONTENT_JOB_CANCELLED_ERROR, type AdminContentJobItem } from '@vietlearning/contracts/api';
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

  it.each([202, 404])('chọn lại tệp và xử lý phản hồi %s khi chạy lại', async (status) => {
    const contentJobs = vi.fn().mockResolvedValue({ items: [job()], nextCursor: null });
    const retryContentJob = status === 202
      ? vi.fn().mockResolvedValue({ jobId: 'new-job' })
      : vi.fn().mockRejectedValue(new AdminRequestError('not-found', 'missing', 404));
    render(<I18nProvider initial="vi">
      <JobsPage client={{ contentJobs, retryContentJob } as unknown as AdminClient} />
    </I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy lại' }));
    const file = new File(['vi,en'], 'source.csv');
    const input = screen.getByLabelText('Chọn lại tệp nguồn cùng định dạng');
    expect(input.getAttribute('accept')).toBe('.csv');
    fireEvent.change(input, { target: { files: [file] } });
    expect(retryContentJob).toHaveBeenCalledWith(job().id, file);
    if (status === 202) {
      expect(await screen.findByText('Đã xếp lượt chạy lại vào hàng chờ.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Chạy lại' })).toBeNull();
    } else {
      expect(await screen.findByText('Máy chủ chưa hỗ trợ.')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Chạy lại' }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('hủy việc nền đang chờ qua hộp xác nhận và chuyển nhãn Đã hủy', async () => {
    const queued = job({ status: 'queued', error: null });
    const contentJobs = vi.fn().mockResolvedValue({ items: [queued], nextCursor: null });
    const cancelContentJob = vi.fn().mockResolvedValue({
      id: queued.id,
      status: 'failed',
      error: CONTENT_JOB_CANCELLED_ERROR,
      updatedAt: '2026-12-20T01:05:00.000Z'
    });
    render(<I18nProvider initial="vi">
      <JobsPage client={{ contentJobs, cancelContentJob } as unknown as AdminClient} />
    </I18nProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy việc nền' }));
    expect(cancelContentJob).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Hủy việc nền đang chờ?' });
    expect(within(dialog).getByText('Hủy việc nền đang chờ?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy việc nền' }));
    await waitFor(() => expect(cancelContentJob).toHaveBeenCalledWith(queued.id));
    expect(await screen.findByText('Đã hủy việc nền đang chờ.')).toBeTruthy();
    expect(screen.getByText('Đã hủy')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hủy việc nền' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chạy lại' })).toBeNull();
  });
});
