import { fireEvent, render, screen } from '@testing-library/react';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import { DIALECT_DICTIONARY, getContentSource, HONORIFIC_PAIRS_20 } from '@vietlearning/content';
import { mediaUrl } from '@vietlearning/exercises';
import type { AuthoringContentEntry as ContentEntry } from '@vietlearning/contracts/api';
import type { Lesson, Unit } from '@vietlearning/contracts/course';
import { expect, it, vi } from 'vitest';
import { LessonPreview } from './LessonPreview';
import type { ContentApi } from './api';

it.each([
  [{ type: 'pronoun', pair: 'hp-801' }, 'honorific_pair',
    { ...HONORIFIC_PAIRS_20[0], id: 'hp-801', speaker: 'tiểu đệ', reviewed: true }, 'tiểu đệ'],
  [{ type: 'dialect', entry: 'de-801', region: 'south' }, 'dialect_entry',
    { id: 'de-801', north: 'ngô', central: 'bắp', south: 'bắp nếp', meaning: 'Ngô', reviewed: true }, 'bắp nếp'],
] as const)('xem trước dùng mục mới đã duyệt cho %s', async (ref, kind, doc, answer) => {
  const approved: ContentEntry = {
    id: doc.id, kind, doc, rev: 1, status: 'approved', origin: 'manual', hash: 'a'.repeat(64),
    editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null, reviewedByShort: null,
    reviewedAt: null, rejectReason: null, deprecated: false,
  };
  const current: ContentEntry = { ...approved, status: 'draft', rev: 2, doc: {} };
  const api = {
    detail: vi.fn(async () => ({ current, approved, revisions: [current, approved] })),
  } as unknown as ContentApi;
  const lesson: Lesson = { id: 'u801l1', title: 'Bài mới', titleEn: 'New lesson', exercises: [ref] };
  const unit: Unit = { id: 'u801', title: 'Chương', titleEn: 'Unit', level: 'A1', icon: '🌱', reviewed: true, lessons: [lesson], testOut: [] };
  const view = render(<LessonPreview api={api} lesson={lesson} unit={unit} onClose={vi.fn()} />);
  try {
    expect(await screen.findByRole('button', { name: answer })).toBeTruthy();
  } finally {
    view.unmount();
  }
});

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

it('bọc khung xem trước trong lớp .cu và tô đúng nét mẫu mới từ mã chữ cái', async () => {
  const strokePath = 'M 150 240 L 150 500';
  const letter: ContentEntry = {
    id: 'l901', kind: 'letter', rev: 1, status: 'draft', origin: 'manual', hash: 'f'.repeat(64),
    doc: {
      id: 'l901', glyph: 'f', kind: 'consonant', sound: 'ép', reviewed: false,
      traceGuide: { width: 440, strokes: [strokePath, 'M 100 320 L 220 320'] },
    },
    editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null,
    reviewedAt: null, reviewedByShort: null, rejectReason: null, deprecated: false,
  };
  const api = {
    detail: vi.fn(async () => ({ current: letter, approved: null, revisions: [letter] })),
    previewMedia: vi.fn(),
    audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn() },
  } as unknown as ContentApi;
  const lesson: Lesson = { id: 'u0al-test', title: 'Tô chữ mới', titleEn: 'Trace custom', exercises: [{ type: 'traceLetter', letter: 'l901' }] };
  const unit: Unit = { id: 'u0a', title: 'Nguyên âm', titleEn: 'Vowels', level: 'A1', icon: '🔤', reviewed: true, lessons: [lesson], testOut: [] };
  const view = render(<LessonPreview api={api} lesson={lesson} unit={unit} onClose={vi.fn()} />);
  try {
    const board = await screen.findByRole('application', { name: 'Khung tô f, nét 1 trên 2' });
    expect(board.closest('.content-preview.cu')).toBeTruthy();
    expect(board.querySelector(`path[d="${strokePath}"]`)).toBeTruthy();
  } finally {
    view.unmount();
  }
});

it.each([
  [{ type: 'pronoun', pair: 'h10' }, HONORIFIC_PAIRS_20.find((item) => item.id === 'h10')!.speaker],
  [{ type: 'dialect', entry: 'd3', region: 'south' }, DIALECT_DICTIONARY.find((item) => item.id === 'd3')!.south],
] as const)('xem trước dùng bản đóng gói khi mục có sẵn trả 404 (%s)', async (ref, answer) => {
  const api = {
    detail: vi.fn(async () => { throw new AdminRequestError('not-found', 'Gateway trả 404', 404, 'not_found'); }),
  } as unknown as ContentApi;
  const lesson: Lesson = { id: 'u-bundled-404', title: 'Bài gốc 404', titleEn: 'Bundled 404', exercises: [ref] };
  const unit: Unit = { id: 'u1', title: 'Chương', titleEn: 'Unit', level: 'A1', icon: '👋', reviewed: true, lessons: [lesson], testOut: [] };
  const view = render(<LessonPreview api={api} lesson={lesson} unit={unit} onClose={vi.fn()} />);
  try {
    expect(await screen.findByRole('button', { name: answer })).toBeTruthy();
  } finally {
    view.unmount();
  }
});

it.each([
  [{ type: 'pronoun', pair: 'h10' }, 'honorific_pair',
    { ...HONORIFIC_PAIRS_20.find((item) => item.id === 'h10')!, reviewed: false },
    HONORIFIC_PAIRS_20.find((item) => item.id === 'h10')!.speaker],
  [{ type: 'dialect', entry: 'd3', region: 'south' }, 'dialect_entry',
    { ...DIALECT_DICTIONARY.find((item) => item.id === 'd3')!, reviewed: false },
    DIALECT_DICTIONARY.find((item) => item.id === 'd3')!.south],
] as const)('xem trước dùng bản đóng gói khi mục có sẵn mới là nháp (%s)', async (ref, kind, doc, answer) => {
  const draft: ContentEntry = {
    id: doc.id, kind, doc, rev: 1, status: 'draft', origin: 'seed', hash: 'b'.repeat(64),
    editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null, reviewedByShort: null,
    reviewedAt: null, rejectReason: null, deprecated: false,
  };
  const api = {
    detail: vi.fn(async () => ({ current: draft, approved: null, revisions: [draft] })),
  } as unknown as ContentApi;
  const lesson: Lesson = { id: 'u-bundled-draft', title: 'Bài gốc nháp', titleEn: 'Bundled draft', exercises: [ref] };
  const unit: Unit = { id: 'u1', title: 'Chương', titleEn: 'Unit', level: 'A1', icon: '👋', reviewed: true, lessons: [lesson], testOut: [] };
  const view = render(<LessonPreview api={api} lesson={lesson} unit={unit} onClose={vi.fn()} />);
  try {
    expect(await screen.findByRole('button', { name: answer })).toBeTruthy();
  } finally {
    view.unmount();
  }
});

it('vẫn báo lỗi khi mục không có trong bản đóng gói trả 404 hoặc chưa duyệt', async () => {
  const missingApi = {
    detail: vi.fn(async () => { throw new AdminRequestError('not-found', 'Gateway trả 404', 404, 'not_found'); }),
  } as unknown as ContentApi;
  const missingLesson: Lesson = { id: 'u-missing', title: 'Thiếu mục', titleEn: 'Missing', exercises: [{ type: 'pronoun', pair: 'hp-999' }] };
  const unit: Unit = { id: 'u1', title: 'Chương', titleEn: 'Unit', level: 'A1', icon: '👋', reviewed: true, lessons: [missingLesson], testOut: [] };
  const missingView = render(<LessonPreview api={missingApi} lesson={missingLesson} unit={unit} onClose={vi.fn()} />);
  try {
    expect(await screen.findByRole('alert')).toBeTruthy();
  } finally {
    missingView.unmount();
  }

  const draft: ContentEntry = {
    id: 'de-999', kind: 'dialect_entry', doc: {}, rev: 1, status: 'draft', origin: 'manual', hash: 'c'.repeat(64),
    editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null, reviewedByShort: null,
    reviewedAt: null, rejectReason: null, deprecated: false,
  };
  const draftApi = {
    detail: vi.fn(async () => ({ current: draft, approved: null, revisions: [draft] })),
  } as unknown as ContentApi;
  const draftLesson: Lesson = { id: 'u-draft', title: 'Chưa duyệt', titleEn: 'Unapproved', exercises: [{ type: 'dialect', entry: 'de-999', region: 'south' }] };
  const draftView = render(<LessonPreview api={draftApi} lesson={draftLesson} unit={unit} onClose={vi.fn()} />);
  try {
    expect(await screen.findByRole('alert')).toBeTruthy();
  } finally {
    draftView.unmount();
  }
});

it.each([
  new AdminRequestError('forbidden', 'Gateway trả 403', 403, 'forbidden'),
  new AdminRequestError('server', 'Gateway trả 500', 500, 'internal_error'),
  new AdminRequestError('offline', 'Mất mạng'),
])('vẫn báo lỗi với lỗi khác 404 (%s) kể cả mục có trong bản đóng gói', async (err) => {
  const api = {
    detail: vi.fn(async () => { throw err; }),
  } as unknown as ContentApi;
  const lesson: Lesson = { id: 'u-err', title: 'Lỗi khác', titleEn: 'Other error', exercises: [{ type: 'pronoun', pair: 'h10' }] };
  const unit: Unit = { id: 'u1', title: 'Chương', titleEn: 'Unit', level: 'A1', icon: '👋', reviewed: true, lessons: [lesson], testOut: [] };
  const view = render(<LessonPreview api={api} lesson={lesson} unit={unit} onClose={vi.fn()} />);
  try {
    expect(await screen.findByRole('alert')).toBeTruthy();
  } finally {
    view.unmount();
  }
});
