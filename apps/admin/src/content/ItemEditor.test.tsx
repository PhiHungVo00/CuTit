import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ContentEntry } from '@vietlearning/contracts/api';
import { ItemEditor } from './ItemEditor';

const entry: ContentEntry = {
  id: 'w800', kind: 'word', rev: 2, status: 'draft', origin: 'manual',
  doc: { id: 'w800', vi: 'cà', en: 'eggplant', reviewed: false },
  editedAt: '2026-12-12T00:00:00.000Z', editedByShort: 'editor',
  reviewedAt: null, reviewedByShort: null, rejectReason: null, deprecated: false,
};
const save = vi.fn(async () => ({ current: entry, approved: null, revisions: [entry] }));
const api = {
  list: vi.fn(async () => ({
    items: [{ ...entry, id: 'm800', kind: 'media' as const, label: 'Quả cà', hasApproved: false }], total: 1,
  })),
  detail: vi.fn(), create: vi.fn(), update: save, transition: vi.fn(),
  searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(),
  audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn() },
};
const open = (status: ContentEntry['status'] = 'draft') => render(
  <ItemEditor api={api} roles={['editor']} kind="word"
    detail={{ current: { ...entry, status }, approved: null, revisions: [] }} onSaved={vi.fn()} />,
);

it('editor không thấy nút duyệt bản đang chờ', () => {
  open('in_review');
  expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
  expect(screen.getByText('Chờ duyệt')).toBeTruthy();
});

it('ô tiếng Việt trống có lỗi và khóa lưu', () => {
  open();
  fireEvent.change(screen.getByLabelText('Tiếng Việt'), { target: { value: '' } });
  expect(screen.getByText('Bạn hãy điền ô này.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(true);
});

it('chỉ lưu tranh được chọn từ kết quả tìm', async () => {
  open();
  fireEvent.change(screen.getByLabelText('Tìm tranh'), { target: { value: 'm800' } });
  expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(await screen.findByRole('button', { name: /Quả cà/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  expect(save).toHaveBeenCalledWith('w800', { ...entry.doc as object, image: 'm800' }, 2);
});
