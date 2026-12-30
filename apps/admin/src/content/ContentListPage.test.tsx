import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { UnsavedChangesProvider } from '../unsaved';
import type { ContentApi, ItemSummary } from './api';
import { ContentListPage } from './ContentListPage';

const makeApi = (overrides: Partial<ContentApi> = {}): ContentApi => ({
  list: vi.fn(), create: vi.fn(), detail: vi.fn(), update: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
  searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(),
  previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
  audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
  ...overrides,
});

it('chuyển lọc loại, trạng thái và nguồn đến Gateway', async () => {
  const sample: ItemSummary = {
    id: 'w801', label: 'cà tím', kind: 'word', status: 'draft', origin: 'import:ai', rev: 1,
    editedAt: '2026-12-12T00:00:00.000Z', deprecated: false, hasApproved: false,
  };
  const list = vi.fn<ContentApi['list']>().mockResolvedValue({ items: [sample], total: 1 });
  render(<ContentListPage api={makeApi({ list })} roles={['editor']} />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Loại nội dung' }), { target: { value: 'word' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái' }), { target: { value: 'draft' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Nguồn' }), { target: { value: 'import:ai' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm nội dung' }), { target: { value: 'ca tim' } });
  expect(await screen.findByRole('button', { name: /cà tím.*w801/ })).toBeTruthy();
  expect(list).toHaveBeenCalledWith({ kind: 'word', status: 'draft', origin: 'import:ai', q: 'ca tim', offset: 0, limit: 20 });
});

it('hỏi khi còn thay đổi chưa lưu mà chọn mục khác hoặc Soạn mục mới', async () => {
  const w1: ItemSummary = { id: 'w801', label: 'cà', kind: 'word', status: 'draft', origin: 'manual', rev: 1, editedAt: '2026-12-12T00:00:00.000Z', deprecated: false, hasApproved: false };
  const w2: ItemSummary = { id: 'w802', label: 'táo', kind: 'word', status: 'draft', origin: 'manual', rev: 1, editedAt: '2026-12-12T00:00:00.000Z', deprecated: false, hasApproved: false };
  const api = makeApi({
    list: vi.fn(async () => ({ items: [w1, w2], total: 2 })),
    detail: vi.fn(async (id) => ({
      current: {
        ...(id === 'w801' ? w1 : w2), hash: 'a'.repeat(64), editedByShort: null, reviewedByShort: null, reviewedAt: null, rejectReason: null,
        doc: { id, vi: id === 'w801' ? 'cà' : 'táo', en: id === 'w801' ? 'eggplant' : 'apple', reviewed: false },
      },
      approved: null, revisions: [],
    })),
  });
  render(
    <UnsavedChangesProvider>
      <ContentListPage api={api} roles={['editor']} />
    </UnsavedChangesProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /cà.*w801/ }));
  const viInput = (await screen.findByLabelText('Tiếng Việt')) as HTMLInputElement;
  fireEvent.change(viInput, { target: { value: 'cà tím' } });

  fireEvent.click(screen.getByRole('button', { name: /táo.*w802/ }));
  expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
  expect((screen.getByLabelText('Tiếng Việt') as HTMLInputElement).value).toBe('cà tím');

  fireEvent.change(screen.getByRole('combobox', { name: 'Soạn mục mới' }), { target: { value: 'word' } });
  expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
  expect((await screen.findByLabelText('Tiếng Việt') as HTMLInputElement).value).toBe('');
});
