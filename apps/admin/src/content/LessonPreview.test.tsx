import { fireEvent, render, screen } from '@testing-library/react';
import { getContentSource } from '@vietlearning/content';
import { mediaUrl } from '@vietlearning/exercises';
import type { ContentEntry } from '@vietlearning/contracts/api';
import type { Lesson, Unit } from '@vietlearning/contracts/course';
import { expect, it, vi } from 'vitest';
import { LessonPreview } from './LessonPreview';

it('dùng từ nháp trong bài chọn đáp án và khôi phục nguồn khi đóng', async () => {
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;
  const createObjectURL = vi.fn(() => 'blob:media-preview');
  const revokeObjectURL = vi.fn();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  try {
    const previous = getContentSource();
    const hash = 'b'.repeat(64);
    const current: ContentEntry = {
      id: 'w800', kind: 'word', rev: 2, status: 'draft', origin: 'manual', hash,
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
    const previewMedia = vi.fn(async () => new Blob(['webp'], { type: 'image/webp' }));
    const api = {
      list: vi.fn(), detail: vi.fn(async (id: string) => id === image.id ?
        { current: image, approved: image, revisions: [image] } : { current, approved, revisions: [current, approved] }),
      create: vi.fn(), update: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
      searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(), previewMedia,
      audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
    };
    const view = render(<LessonPreview api={api} unit={unit} lesson={lesson} onClose={() => view.unmount()} />);
    expect(await screen.findByRole('button', { name: 'cà tím bản nháp' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'cà bản duyệt' })).toBeNull();
    expect(previewMedia).toHaveBeenCalledWith(file);
    expect(mediaUrl(image.id)).toBe('blob:media-preview');
    fireEvent.click(screen.getByRole('button', { name: 'Đóng xem trước' }));
    expect(getContentSource()).toBe(previous);
    expect(mediaUrl(image.id)).toBeUndefined();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:media-preview');
  } finally {
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
  }
});

it('bỏ qua riêng tranh tải xem trước thất bại mà không làm hỏng cả màn xem trước', async () => {
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;
  const createObjectURL = vi.fn(() => 'blob:ok-preview');
  const revokeObjectURL = vi.fn();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  try {
    const hash = 'c'.repeat(64);
    const base = {
      rev: 1, status: 'approved' as const, origin: 'manual' as const, hash,
      editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null,
      reviewedAt: null, reviewedByShort: null, rejectReason: null, deprecated: false,
    };
    const wordOk: ContentEntry = {
      ...base, id: 'w801', kind: 'word',
      doc: { id: 'w801', vi: 'quả táo', en: 'apple', image: 'm801', reviewed: true },
    };
    const wordMissing: ContentEntry = {
      ...base, id: 'w802', kind: 'word',
      doc: { id: 'w802', vi: 'quả lê', en: 'pear', image: 'm802', reviewed: true },
    };
    const fileOk = `${'d'.repeat(64)}.webp`;
    const fileMissing = `${'e'.repeat(64)}.webp`;
    const imageOk: ContentEntry = {
      ...base, id: 'm801', kind: 'media',
      doc: { id: 'm801', kind: 'image', source: 'fluent', license: 'MIT', credit: 'Microsoft', altVi: 'Táo', altEn: 'Apple', file: fileOk, reviewed: true },
    };
    const imageMissing: ContentEntry = {
      ...base, id: 'm802', kind: 'media',
      doc: { id: 'm802', kind: 'image', source: 'fluent', license: 'MIT', credit: 'Microsoft', altVi: 'Lê', altEn: 'Pear', file: fileMissing, reviewed: true },
    };
    const byId = new Map<string, ContentEntry>([
      [wordOk.id, wordOk], [wordMissing.id, wordMissing],
      [imageOk.id, imageOk], [imageMissing.id, imageMissing],
    ]);
    const lesson: Lesson = {
      id: 'u801-l1', title: 'Thử tranh lỗi', titleEn: 'Missing image preview',
      exercises: [
        { type: 'meaning', word: 'w801', dir: 'en-vi' },
        { type: 'meaning', word: 'w802', dir: 'en-vi' },
      ],
    };
    const unit: Unit = { id: 'u801', title: 'Trái cây', titleEn: 'Fruits', icon: '🍎', level: 'A1', reviewed: false, lessons: [lesson], testOut: [] };
    const previewMedia = vi.fn(async (file: string) => {
      if (file === fileMissing) throw Object.assign(new Error('Not Found'), { status: 404 });
      return new Blob(['webp'], { type: 'image/webp' });
    });
    const api = {
      list: vi.fn(),
      detail: vi.fn(async (id: string) => {
        const entry = byId.get(id)!;
        return { current: entry, approved: entry, revisions: [entry] };
      }),
      create: vi.fn(), update: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
      searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(), previewMedia,
      audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
    };
    const view = render(<LessonPreview api={api} unit={unit} lesson={lesson} onClose={() => view.unmount()} />);
    try {
      expect(await screen.findByRole('button', { name: 'quả táo' })).toBeTruthy();
      expect(previewMedia).toHaveBeenCalledWith(fileOk);
      expect(previewMedia).toHaveBeenCalledWith(fileMissing);
      expect(mediaUrl(imageOk.id)).toBe('blob:ok-preview');
      expect(mediaUrl(imageMissing.id)).toBeUndefined();
      fireEvent.click(screen.getByRole('button', { name: 'Đóng xem trước' }));
      expect(mediaUrl(imageOk.id)).toBeUndefined();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:ok-preview');
    } finally {
      view.unmount();
    }
  } finally {
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
  }
});
