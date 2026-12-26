import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ContentApi, ItemSummary } from './api';
import { ContentListPage } from './ContentListPage';

it('chuyển lọc loại, trạng thái và nguồn đến Gateway', async () => {
  const sample: ItemSummary = {
    id: 'w801', label: 'cà tím', kind: 'word', status: 'draft', origin: 'import:ai', rev: 1,
    editedAt: '2026-12-12T00:00:00.000Z', deprecated: false, hasApproved: false,
  };
  const list = vi.fn<ContentApi['list']>().mockResolvedValue({ items: [sample], total: 1 });
  render(<ContentListPage api={{
    list, create: vi.fn(), detail: vi.fn(), update: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
    searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(),
    previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
    audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
  }} roles={['editor']} />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Loại nội dung' }), { target: { value: 'word' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái' }), { target: { value: 'draft' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Nguồn' }), { target: { value: 'import:ai' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm nội dung' }), { target: { value: 'ca tim' } });
  expect(await screen.findByRole('button', { name: /cà tím.*w801/ })).toBeTruthy();
  expect(list).toHaveBeenCalledWith({ kind: 'word', status: 'draft', origin: 'import:ai', q: 'ca tim', offset: 0, limit: 20 });
});
