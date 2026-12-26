import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ContentEntry } from '@vietlearning/contracts/api';
import { UnitLessonPage } from './UnitLessonPage';

it('khóa xếp lại khóa học đang chờ duyệt', async () => {
  const current: ContentEntry = {
    id: 'vi-a1', kind: 'course', doc: { id: 'vi-a1', unitIds: ['u801', 'u802'] },
    rev: 2, status: 'in_review', origin: 'manual', hash: 'a'.repeat(64), editedAt: '2026-12-12T00:00:00.000Z',
    editedByShort: 'editor01', reviewedByShort: null, reviewedAt: null, rejectReason: null, deprecated: false,
  };
  const api = {
    detail: vi.fn(async () => ({ current, approved: null, revisions: [current] })),
    list: vi.fn(async () => ({ items: [], total: 0 })),
    update: vi.fn(), create: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
    searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(),
    previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
    audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
  };
  render(<UnitLessonPage api={api} roles={['reviewer']} />);
  expect(await screen.findByRole('button', { name: 'u801' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đưa u801 xuống' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Duyệt' })).toBeTruthy();
});
