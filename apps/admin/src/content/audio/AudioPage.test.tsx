import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

it('tạo TTS cho cả 4 loại storyLine/passage/situation/dialogue ngay từ mục Tiếng còn thiếu', async () => {
  const synth = vi.fn().mockResolvedValue({
    id: '33333333-3333-4333-8333-333333333333', text: 'Bé đi học.', dialect: 'central',
    key: 'b'.repeat(64), status: 'in_review', origin: 'worker', createdAt: '2026-12-27T00:00:00.000Z',
    needsHuman: true, canReview: false, canDelete: true, rejectReason: null,
  });
  const api = {
    ...mockApi(),
    contentAudio: vi.fn().mockResolvedValue({ items: [] }),
    contentAudioUpload: vi.fn(),
    contentAudioSynthesize: synth,
    contentAudioDelete: vi.fn().mockResolvedValue({ removed: true as const }),
  };
  api.contentAudioCoverage.mockResolvedValue({ units: [
    { id: 'u1', title: 'Chương một', titleEn: 'Unit one', groups: [
      { kind: 'storyLine', dialect: 'central', total: 1, covered: 0, missing: ['Dòng truyện thiếu.'] },
      { kind: 'passage', dialect: 'north', total: 1, covered: 0, missing: ['Đoạn đọc thiếu.'] },
      { kind: 'situation', dialect: 'south', total: 1, covered: 0, missing: ['Tình huống thiếu.'] },
      { kind: 'dialogue', dialect: 'north', total: 1, covered: 0, missing: ['Nhánh hội thoại thiếu.'] },
    ] },
  ] });
  render(<AudioPage api={api} mayReview={false} roles={['editor']} mode="coverage" />);
  fireEvent.click(await screen.findByText('Dòng truyện · Miền Trung (1)'));
  fireEvent.click(screen.getByRole('button', { name: 'Tạo / tải tiếng: Dòng truyện thiếu.' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Tạo âm thanh' }));
  await waitFor(() => expect(synth).toHaveBeenCalledWith({ text: 'Dòng truyện thiếu.', dialect: 'central' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }));
  await waitFor(() => expect(api.contentAudioCoverage).toHaveBeenCalledTimes(2));

  for (const [summary, text] of [
    ['Đoạn đọc · Miền Bắc (1)', 'Đoạn đọc thiếu.'],
    ['Tình huống · Miền Nam (1)', 'Tình huống thiếu.'],
    ['Nhánh hội thoại · Miền Bắc (1)', 'Nhánh hội thoại thiếu.'],
  ]) {
    fireEvent.click(screen.getByText(summary));
    expect(screen.getByRole('button', { name: `Tạo / tải tiếng: ${text}` })).toBeTruthy();
  }
});

it('hàng chờ nghe duyệt: reviewer xóa được bản canDelete=true, không hiện Xóa khi canDelete=false', async () => {
  const del = vi.fn().mockResolvedValue({ removed: true as const });
  const deletable: AdminAudioQueueItem = {
    id: 'del-1', text: 'Bản cần xóa', dialect: 'north', key: 'c'.repeat(64), origin: 'worker',
    needsHuman: true, canReview: false, canDelete: true, createdAt: '2026-12-27T00:00:00.000Z',
  };
  const locked: AdminAudioQueueItem = {
    ...deletable, id: 'lock-1', text: 'Bản nằm trong gói', canDelete: false,
  };
  const api = { ...mockApi(), contentAudioDelete: del };
  api.contentAudioQueue.mockResolvedValue({ items: [deletable, locked], nextOffset: null });
  render(<AudioPage api={api} mayReview roles={['reviewer']} mode="queue" />);
  const rowDel = (await screen.findByText('Bản cần xóa')).closest('li')!;
  const rowLock = screen.getByText('Bản nằm trong gói').closest('li')!;
  expect(within(rowLock).queryByRole('button', { name: 'Xóa' })).toBeNull();
  fireEvent.click(within(rowDel).getByRole('button', { name: 'Xóa' }));
  const dialog = screen.getByRole('dialog', { name: 'Xóa bản ghi âm thanh này?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa bản ghi âm thanh' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('del-1'));
  expect(await screen.findByText('Đã xóa bản ghi âm thanh.')).toBeTruthy();
});
