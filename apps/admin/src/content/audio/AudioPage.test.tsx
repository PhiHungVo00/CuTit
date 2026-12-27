import { fireEvent, render, screen, within } from '@testing-library/react';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import type { AdminAudioQueueItem } from '@vietlearning/contracts/api';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import { AudioPage } from './AudioPage';

function mockApi() {
  return {
    contentAudioCoverage: vi.fn<React.ComponentProps<typeof AudioPage>['api']['contentAudioCoverage']>().mockResolvedValue({ units: [] }),
    contentAudioQueue: vi.fn<React.ComponentProps<typeof AudioPage>['api']['contentAudioQueue']>().mockResolvedValue({ items: [], nextOffset: null }),
    contentAudioPreview: vi.fn().mockResolvedValue(new Blob(['wav'], { type: 'audio/wav' })),
    contentAudioReview: vi.fn().mockResolvedValue({}),
  };
}

afterEach(() => vi.unstubAllGlobals());

it('hiện độ phủ ba miền và danh sách câu thiếu theo chương', async () => {
  const api = mockApi();
  api.contentAudioCoverage.mockResolvedValue({ units: [
    { id: 'u1', title: 'Chương một', titleEn: 'Unit one', groups: [
      { kind: 'sentence', dialect: 'north', total: 1, covered: 1, missing: [] },
      { kind: 'sentence', dialect: 'central', total: 1, covered: 0, missing: ['Bé đi học.'] },
      { kind: 'sentence', dialect: 'south', total: 1, covered: 1, missing: [] },
    ] },
    { id: 'u2', title: 'Chương hai', titleEn: 'Unit two', groups: [] },
  ] });
  render(<AudioPage api={api} mayReview={false} />);
  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
    'Loại nội dung', 'Miền Bắc', 'Miền Trung', 'Miền Nam',
  ]);
  expect(within(table).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['1 / 1', '0 / 1', '1 / 1']);
  fireEvent.click(screen.getByText('Câu · Miền Trung (1)'));
  expect(screen.getByText('Bé đi học.')).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox', { name: 'Chương' }), { target: { value: 'u2' } });
  expect(screen.queryByText('Bé đi học.')).toBeNull();
  expect(api.contentAudioQueue).not.toHaveBeenCalled();
});

it.each([
  { lang: 'vi' as const, message: 'Máy chủ chưa hỗ trợ trang Tiếng đọc.', queue: 'Chờ nghe duyệt' },
  { lang: 'en' as const, message: 'The server does not support the Speech audio page yet.', queue: 'Review queue' },
])('báo máy chủ cũ trả 404 ở cả hai mục ($lang)', async ({ lang, message, queue }) => {
  const api = mockApi();
  const missing = new AdminRequestError('not-found', 'route missing', 404);
  api.contentAudioCoverage.mockRejectedValue(missing);
  api.contentAudioQueue.mockRejectedValue(missing);
  render(<I18nProvider initial={lang}><AudioPage api={api} mayReview /></I18nProvider>);
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  fireEvent.click(screen.getByRole('button', { name: queue }));
  expect((await screen.findByRole('alert')).textContent).toBe(message);
});

it('tải bản nghe theo yêu cầu, giấu thao tác tự duyệt và gửi đúng lý do từ chối', async () => {
  const api = mockApi();
  const pending: AdminAudioQueueItem = {
    id: 'other', text: 'Bé đi học.', dialect: 'central', key: 'a'.repeat(64), origin: 'record',
    needsHuman: true, canReview: true, createdAt: '2026-12-27T00:00:00.000Z',
  };
  const own = { ...pending, id: 'own', text: 'Bản ghi của mình', canReview: false };
  api.contentAudioQueue.mockResolvedValueOnce({ items: [pending, own], nextOffset: null })
    .mockResolvedValue({ items: [own], nextOffset: null });
  const createObjectURL = vi.fn(() => 'blob:test');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  });
  render(<AudioPage api={api} mayReview />);
  fireEvent.click(screen.getByRole('button', { name: 'Chờ nghe duyệt' }));
  const other = (await screen.findByText(pending.text)).closest('li')!;
  const self = screen.getByText(own.text).closest('li')!;
  expect(within(self).queryByRole('button', { name: 'Duyệt' })).toBeNull();
  expect(within(self).queryByRole('button', { name: 'Từ chối' })).toBeNull();
  expect(api.contentAudioPreview).not.toHaveBeenCalled();
  fireEvent.click(within(other).getByRole('button', { name: 'Tải bản nghe' }));
  expect((await within(other).findByLabelText('Nghe bản ghi')).getAttribute('src')).toBe('blob:test');
  expect(api.contentAudioPreview).toHaveBeenCalledWith(pending.key);
  fireEvent.click(within(other).getByRole('button', { name: 'Từ chối' }));
  fireEvent.change(within(other).getByRole('textbox', { name: 'Lý do từ chối' }), { target: { value: '  Đọc lại câu.  ' } });
  fireEvent.submit(within(other).getByRole('textbox').closest('form')!);
  await screen.findByText('Đã lưu kết quả duyệt.');
  expect(api.contentAudioReview).toHaveBeenCalledWith(pending.id, 'reject', { reason: 'Đọc lại câu.' });
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
});
