import { fireEvent, render, screen } from '@testing-library/react';
import { getContentSource } from '@vietlearning/content';
import { mediaUrl } from '@vietlearning/exercises';
import type { ContentEntry } from '@vietlearning/contracts/api';
import type { Lesson, Unit } from '@vietlearning/contracts/course';
import { expect, it, vi } from 'vitest';
import { LessonPreview } from './LessonPreview';

it('dùng từ nháp trong bài chọn đáp án và khôi phục nguồn khi đóng', async () => {
  const previous = getContentSource();
  const current: ContentEntry = {
    id: 'w800', kind: 'word', rev: 2, status: 'draft', origin: 'manual',
    doc: { id: 'w800', vi: 'cà tím bản nháp', en: 'eggplant', image: 'm800', reviewed: false },
    editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null,
    reviewedAt: null, reviewedByShort: null, rejectReason: null, deprecated: false,
  };
  const approved: ContentEntry = { ...current, status: 'approved', rev: 1, doc: { id: 'w800', vi: 'cà bản duyệt', en: 'eggplant', reviewed: true } };
  const lesson: Lesson = { id: 'u800-l1', title: 'Thử bài', titleEn: 'Preview', exercises: [{ type: 'meaning', word: 'w800', dir: 'en-vi' }] };
  const unit: Unit = { id: 'u800', title: 'Rau củ', titleEn: 'Vegetables', icon: '🌱', level: 'A1', reviewed: false, lessons: [lesson], testOut: [] };
  const file = `${'a'.repeat(64)}.webp`;
  const image: ContentEntry = {
    ...approved, id: 'm800', kind: 'media',
    doc: { id: 'm800', kind: 'image', source: 'fluent', license: 'MIT', credit: 'Microsoft', altVi: 'Cà tím', altEn: 'Eggplant', file, reviewed: true },
  };
  const api = {
    list: vi.fn(), detail: vi.fn(async (id: string) => id === image.id ?
      { current: image, approved: image, revisions: [image] } : { current, approved, revisions: [current, approved] }),
    create: vi.fn(), update: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
    searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(),
    audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn() },
  };
  const view = render(<LessonPreview api={api} unit={unit} lesson={lesson} onClose={() => view.unmount()} />);
  expect(await screen.findByRole('button', { name: 'cà tím bản nháp' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'cà bản duyệt' })).toBeNull();
  expect(mediaUrl(image.id)).toMatch(new RegExp(`/media/${file}$`));
  fireEvent.click(screen.getByRole('button', { name: 'Đóng xem trước' }));
  expect(getContentSource()).toBe(previous);
  expect(mediaUrl(image.id)).toBeUndefined();
});
