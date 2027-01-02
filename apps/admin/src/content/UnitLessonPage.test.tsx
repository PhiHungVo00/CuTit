import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import type { AuthoringContentEntry as ContentEntry } from '@vietlearning/contracts/api';
import { UnitSchema } from '@vietlearning/contracts/course';
import { I18nProvider } from '../i18n';
import { UnsavedChangesProvider } from '../unsaved';
import { UnitLessonPage } from './UnitLessonPage';
import { ExerciseForm } from './ExerciseForm';
import type { ContentApi, ItemSummary } from './api';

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

const entry = (id: string, kind: ContentEntry['kind'], doc: ContentEntry['doc']): ContentEntry => ({
  id, kind, doc, rev: 1, status: 'approved', origin: 'seed', hash: 'a'.repeat(64),
  editedAt: '2026-12-12T00:00:00.000Z', editedByShort: null, reviewedByShort: null,
  reviewedAt: null, rejectReason: null, deprecated: false,
});
const detail = (current: ContentEntry) => ({ current, approved: current, revisions: [current] });
const summary = (row: ContentEntry): ItemSummary => ({ ...row, label: row.id, hasApproved: true });
const makeApi = (overrides: Partial<ContentApi> = {}): ContentApi => ({
  list: vi.fn(), detail: vi.fn(), update: vi.fn(), create: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
  searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(), previewMedia: vi.fn(),
  audio: { list: vi.fn(), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn() },
  ...overrides,
});

it('thêm chương chưa có trong thứ tự bằng mã đã cấp', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u1'] });
  const unit = entry('u801', 'unit', { id: 'u801' });
  const api = makeApi({
    detail: vi.fn(async () => detail(course)),
    list: vi.fn(async () => ({ items: [summary(unit)], total: 1 })),
    update: vi.fn(async (_id, doc) => detail({ ...course, doc })),
  });
  render(<UnitLessonPage api={api} roles={['editor']} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Thêm vào thứ tự · u801' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thứ tự chủ đề' }));
  await waitFor(() => expect(api.update).toHaveBeenCalledWith(
    course.id, { id: course.id, unitIds: ['u1', unit.id] }, course.rev, course.hash,
  ));
});

it.each([true, undefined] as const)('đổi trạng thái chương và bài, lưu kịch bản đã duyệt cùng mã cũ (%s)', async (inactive) => {
  const lesson = { id: 'u801l1', title: 'Chào hỏi', titleEn: 'Greetings', inactive, exercises: [] };
  const unit = entry('u801', 'unit', {
    id: 'u801', level: 'A1', title: 'Bài đầu', titleEn: 'First unit', icon: '🌱', reviewed: true,
    inactive, lessons: [lesson], testOut: [],
  });
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: [unit.id] });
  const scenario = entry('sc-81', 'roleplay_scenario', { id: 'sc-81', title: 'Gặp bạn mới' });
  const update = vi.fn(async (_id: string, doc: Record<string, unknown>) => detail({ ...unit, doc }));
  const api = makeApi({
    detail: vi.fn(async (id) => detail(id === unit.id ? unit : id === course.id ? course : scenario)),
    list: vi.fn(async ({ kind } = {}) => ({ items: [summary(kind === 'unit' ? unit : scenario)], total: 1 })),
    update,
  });
  render(<UnitLessonPage api={api} roles={['editor']} initialUnitId={unit.id} />);

  fireEvent.click(await screen.findByRole('button', { name: inactive ? 'Đưa chương vào lộ trình' : 'Đưa chương ra khỏi lộ trình' }));
  fireEvent.click(screen.getByRole('button', { name: inactive ? 'Bật lại bài' : 'Ngừng dùng bài' }));
  fireEvent.focus(screen.getByRole('searchbox', { name: 'Tìm kịch bản nhập vai' }));
  fireEvent.click(await screen.findByRole('button', { name: /Gặp bạn mới/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  const saved = UnitSchema.parse(update.mock.calls[0][1]);
  expect(saved.id).toBe(unit.id);
  expect(saved.inactive).toBe(inactive ? undefined : true);
  expect(saved.lessons[0]).toMatchObject({ id: lesson.id, inactive: inactive ? undefined : true, roleplay: scenario.id });
  expect(api.deprecate).not.toHaveBeenCalled();
});

it.each([
  ['pronoun', 'honorific_pair', { speaker: 'ta', listener: 'ngươi' }, /ta – ngươi/, { type: 'pronoun', pair: 'custom' }],
  ['dialect', 'dialect_entry', { north: 'dứa', central: 'thơm' }, /dứa → thơm/, { type: 'dialect', entry: 'custom', region: 'central' }],
] as const)('chọn bài %s từ bản đã duyệt dù kho có bản nháp mới', async (type, kind, doc, label, ref) => {
  const approved = entry('custom', kind, doc);
  const current = { ...approved, status: 'draft' as const, rev: 2, doc: {} };
  const draftOnly = { ...summary(current), id: 'draft-only', hasApproved: false };
  const deprecated = { ...summary(current), id: 'deprecated' };
  const api = makeApi({
    list: vi.fn(async () => ({ items: [draftOnly, deprecated, summary(current)], total: 3 })),
    detail: vi.fn(async (id) => ({ current, approved: { ...approved, deprecated: id === deprecated.id }, revisions: [current, approved] })),
  });
  const onAdd = vi.fn();
  render(<ExerciseForm api={api} onAdd={onAdd} />);
  fireEvent.change(screen.getByLabelText('Chọn dạng bài'), { target: { value: type } });
  fireEvent.focus(screen.getByRole('searchbox'));
  fireEvent.click(await screen.findByRole('button', { name: label }));
  fireEvent.click(screen.getByRole('button', { name: 'Thêm bài tập' }));
  expect(onAdd).toHaveBeenCalledWith(ref);
  expect(api.detail).not.toHaveBeenCalledWith(draftOnly.id);
});

it('hiện thông báo Gateway cũ trả 404 khi tìm nội dung đã duyệt', async () => {
  const api = makeApi({ list: vi.fn().mockRejectedValue(new AdminRequestError('not-found', 'Not Found', 404)) });
  render(<ExerciseForm api={api} onAdd={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Chọn dạng bài'), { target: { value: 'pronoun' } });
  fireEvent.focus(screen.getByRole('searchbox'));
  expect((await screen.findByRole('alert')).textContent).toContain('Máy chủ chưa hỗ trợ');
});

it('danh sách bài tập hiện chữ tiếng Việt kèm mã nhỏ, không gọi chi tiết từng mục, thiếu nhãn thì hiện mã', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u1'] });
  const unit = entry('u1', 'unit', {
    id: 'u1', level: 'A1', title: 'Chủ đề 1', titleEn: 'Unit 1', icon: '🌱', reviewed: true,
    lessons: [{
      id: 'u1l1', title: 'Bài 1', titleEn: 'Lesson 1',
      exercises: [
        { type: 'meaning', word: 'w1', dir: 'vi-en' },
        { type: 'listen', word: 'w1', dir: 'vi-en' },
        { type: 'build', sentence: 'cs1' },
        { type: 'dialect', entry: 'd1', region: 'south' },
        { type: 'meaning', word: 'w-missing', dir: 'vi-en' },
      ],
    }],
    testOut: [],
  });
  const labelled: Record<string, ItemSummary[]> = {
    unit: [summary(unit)],
    word: [{ ...summary(unit), id: 'w1', kind: 'word', label: 'xin chào' }],
    sentence: [{ ...summary(unit), id: 'cs1', kind: 'sentence', label: 'Chào cô' }],
    dialect_entry: [{ ...summary(unit), id: 'd1', kind: 'dialect_entry', label: 'dứa' }],
  };
  const detailMock = vi.fn(async (id: string) => {
    if (id === 'vi-a1') return detail(course);
    if (id === 'u1') return detail(unit);
    throw new Error('not found');
  });
  const listMock = vi.fn(async (query?: { kind?: string }) => {
    const items = labelled[query?.kind ?? ''] ?? [];
    return { items, total: items.length };
  });
  const api = makeApi({ detail: detailMock, list: listMock });

  render(<UnitLessonPage api={api} roles={['editor']} initialUnitId="u1" />);
  expect(await screen.findByText('Chào cô')).toBeTruthy();
  expect(screen.getAllByText('xin chào')).toHaveLength(2);
  expect(screen.getByText('dứa')).toBeTruthy();
  expect(screen.getByText('w-missing')).toBeTruthy();
  expect(detailMock.mock.calls.map(([id]) => id).filter((id) => id !== 'vi-a1' && id !== 'u1')).toEqual([]);
  expect(listMock.mock.calls.filter(([query]) => query?.kind === 'word')).toHaveLength(1);
});

it('hỏi khi còn thay đổi chưa lưu ở chủ đề mà chọn chủ đề khác', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u1', 'u2'] });
  const u1 = entry('u1', 'unit', { id: 'u1', level: 'A1', title: 'Một', titleEn: 'One', icon: '🌱', reviewed: true, lessons: [], testOut: [] });
  const u2 = entry('u2', 'unit', { id: 'u2', level: 'A1', title: 'Hai', titleEn: 'Two', icon: '🌿', reviewed: true, lessons: [], testOut: [] });
  const api = makeApi({
    detail: vi.fn(async (id) => detail(id === 'vi-a1' ? course : id === 'u1' ? u1 : u2)),
    list: vi.fn(async () => ({ items: [{ ...u1, label: 'Một', hasApproved: true }, { ...u2, label: 'Hai', hasApproved: true }], total: 2 })),
  });

  render(
    <UnsavedChangesProvider>
      <UnitLessonPage api={api} roles={['editor']} initialUnitId="u1" />
    </UnsavedChangesProvider>,
  );
  const titleInput = (await screen.findByLabelText('Tiêu đề tiếng Việt')) as HTMLInputElement;
  fireEvent.change(titleInput, { target: { value: 'Một đã sửa' } });

  fireEvent.click(screen.getByRole('button', { name: /Hai.*u2/ }));
  expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
  expect((screen.getByLabelText('Tiêu đề tiếng Việt') as HTMLInputElement).value).toBe('Một đã sửa');

  fireEvent.click(screen.getByRole('button', { name: /Hai.*u2/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
  expect((await screen.findByDisplayValue('Hai'))).toBeTruthy();
});

it('chỉ reviewer và owner thấy nút Xóa hẳn bài; editor không thấy', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u801'] });
  const unit = entry('u801', 'unit', {
    id: 'u801', level: 'A1', title: 'Chủ đề', titleEn: 'Unit', icon: '🌱', reviewed: false,
    lessons: [{ id: 'u801l1', title: 'Bài nháp', titleEn: 'Draft lesson', exercises: [] }],
    testOut: [],
  });
  const api = makeApi({
    detail: vi.fn(async (id) => detail(id === 'vi-a1' ? course : unit)),
    list: vi.fn(async () => ({ items: [summary(unit)], total: 1 })),
    deleteLesson: vi.fn(async () => ({ removed: true as const })),
  });
  const view = render(<UnitLessonPage api={api} roles={['editor']} initialUnitId="u801" />);
  expect(await screen.findByRole('button', { name: 'Ngừng dùng bài' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xóa hẳn bài' })).toBeNull();
  view.unmount();

  const reviewerView = render(<UnitLessonPage api={api} roles={['reviewer']} initialUnitId="u801" />);
  expect(await screen.findByRole('button', { name: 'Xóa hẳn bài' })).toBeTruthy();
  reviewerView.unmount();

  render(<UnitLessonPage api={api} roles={['owner']} initialUnitId="u801" />);
  expect(await screen.findByRole('button', { name: 'Xóa hẳn bài' })).toBeTruthy();
});

it('xóa hẳn bài chưa phát hành cần xác nhận, đồng bộ hash mới và giữ nguyên thay đổi chưa lưu khác', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u801'] });
  const l1 = { id: 'u801l1', title: 'Bài xóa', titleEn: 'Delete me', exercises: [] };
  const l2 = { id: 'u801l2', title: 'Bài giữ', titleEn: 'Keep me', exercises: [] };
  const hash1 = 'a'.repeat(64);
  const hash2 = 'b'.repeat(64);
  const unitV1: ContentEntry = {
    ...entry('u801', 'unit', { id: 'u801', level: 'A1', title: 'Chương 1', titleEn: 'Unit 1', icon: '🌱', reviewed: false, lessons: [l1, l2], testOut: [] }),
    hash: hash1,
  };
  const unitAfterDelete: ContentEntry = {
    ...unitV1,
    hash: hash2,
    doc: { ...(unitV1.doc as object), lessons: [l2] },
  };
  let unitCalls = 0;
  const deleteLesson = vi.fn(async () => ({ removed: true as const }));
  const update = vi.fn(async (_id: string, doc: Record<string, unknown>) => detail({ ...unitAfterDelete, doc, rev: 2 }));
  const api = makeApi({
    detail: vi.fn(async (id) => {
      if (id === 'vi-a1') return detail(course);
      unitCalls += 1;
      return detail(unitCalls === 1 ? unitV1 : unitAfterDelete);
    }),
    list: vi.fn(async () => ({ items: [summary(unitV1)], total: 1 })),
    deleteLesson,
    update,
  });

  render(<UnitLessonPage api={api} roles={['reviewer']} initialUnitId="u801" />);
  const lessonSection = () => document.querySelector('.content-lesson') as HTMLElement;
  // Sửa bài thứ hai (chưa lưu)
  fireEvent.click(await screen.findByRole('button', { name: /^Bài giữ\s/ }));
  fireEvent.change(within(lessonSection()).getByLabelText('Tiêu đề tiếng Việt'), { target: { value: 'Bài giữ đã sửa' } });

  // Chọn bài thứ nhất để xóa: hủy không gọi API
  fireEvent.click(screen.getByRole('button', { name: /^Bài xóa\s/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Xóa hẳn bài' }));
  const dialog = screen.getByRole('dialog', { name: 'Xóa hẳn bài “Bài xóa”?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
  expect(deleteLesson).not.toHaveBeenCalled();

  // Xác nhận xóa: gọi API với hash cũ, tải lại hash mới và giữ thay đổi chưa lưu của bài thứ hai
  fireEvent.click(screen.getByRole('button', { name: 'Xóa hẳn bài' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận xóa hẳn' }));
  await waitFor(() => expect(deleteLesson).toHaveBeenCalledWith('u801', 'u801l1', hash1));
  expect(await screen.findByText('Đã xóa hẳn bài chưa phát hành.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Bài xóa\s/ })).toBeNull();
  expect((within(lessonSection()).getByLabelText('Tiêu đề tiếng Việt') as HTMLInputElement).value).toBe('Bài giữ đã sửa');

  // Lưu thay đổi còn lại phải gửi kèm hash mới sau khi xóa
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(
    'u801',
    expect.objectContaining({ lessons: [{ ...l2, title: 'Bài giữ đã sửa' }] }),
    1,
    hash2,
  ));
});

it.each(['vi', 'en'] as const)('xóa bài đã phát hành bị chặn: hiện lỗi dễ hiểu chỉ ngừng dùng (%s)', async (lang) => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u0a'] });
  const unit = entry('u0a', 'unit', {
    id: 'u0a', level: 'A1', title: 'Nguyên âm', titleEn: 'Vowels', icon: '🔤', reviewed: true,
    lessons: [{ id: 'u0al2', title: 'ă và â', titleEn: 'ă and â', exercises: [] }],
    testOut: [],
  });
  const deleteLesson = vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'bad_state', 409, 'bad_state'));
  const api = makeApi({
    detail: vi.fn(async (id) => detail(id === 'vi-a1' ? course : unit)),
    list: vi.fn(async () => ({ items: [summary(unit)], total: 1 })),
    deleteLesson,
  });

  render(
    <I18nProvider initial={lang}>
      <UnitLessonPage api={api} roles={['owner']} initialUnitId="u0a" />
    </I18nProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: lang === 'vi' ? 'Xóa hẳn bài' : 'Delete lesson' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: lang === 'vi' ? 'Xác nhận xóa hẳn' : 'Confirm delete' }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain(lang === 'vi' ? 'Ngừng dùng bài' : 'deactivate it');
  expect(screen.getByRole('button', { name: /^ă và â\s/ })).toBeTruthy();
});

it('bài mới chưa lưu bỏ tại chỗ, không gọi DELETE và giữ nguyên sửa đổi khác', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u801'] });
  const l1 = { id: 'u801l1', title: 'Bài cũ', titleEn: 'Old lesson', exercises: [] };
  const unit = entry('u801', 'unit', {
    id: 'u801', level: 'A1', title: 'Chủ đề', titleEn: 'Unit', icon: '🌱', reviewed: false,
    lessons: [l1], testOut: [],
  });
  const deleteLesson = vi.fn();
  const api = makeApi({
    detail: vi.fn(async (id) => detail(id === 'vi-a1' ? course : unit)),
    list: vi.fn(async () => ({ items: [summary(unit)], total: 1 })),
    deleteLesson,
  });

  render(<UnitLessonPage api={api} roles={['editor']} initialUnitId="u801" />);
  const lessonSection = () => document.querySelector('.content-lesson') as HTMLElement;
  await screen.findByRole('button', { name: /^Bài cũ\s/ });
  fireEvent.change(within(lessonSection()).getByLabelText('Tiêu đề tiếng Việt'), { target: { value: 'Bài cũ đã sửa' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm bài học' }));
  expect(screen.queryByRole('button', { name: 'Xóa hẳn bài' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ bài mới' }));
  expect(deleteLesson).not.toHaveBeenCalled();
  expect(await screen.findByText('Đã bỏ bài mới chưa lưu.')).toBeTruthy();
  expect((within(lessonSection()).getByLabelText('Tiêu đề tiếng Việt') as HTMLInputElement).value).toBe('Bài cũ đã sửa');
});

it('ExerciseForm tô chữ nạp được nét mẫu mới (traceGuide) và lưu mã mục vào exercise.glyph', async () => {
  const withGuide = entry('l901', 'letter', {
    id: 'l901', glyph: 'f', kind: 'consonant', sound: 'ép', reviewed: false,
    traceGuide: { width: 440, strokes: ['M 150 240 L 150 500'] },
  });
  const noGuide = entry('l902', 'letter', {
    id: 'l902', glyph: 'z', kind: 'consonant', sound: 'dét', reviewed: false,
  });
  const deprecatedGuide: ContentEntry = {
    ...entry('l903', 'letter', {
      id: 'l903', glyph: 'w', kind: 'consonant', sound: 'vê kép', reviewed: false,
      traceGuide: { width: 440, strokes: ['M 100 200 L 160 500'] },
    }),
    deprecated: true,
  };
  const api = makeApi({
    list: vi.fn(async () => ({ items: [summary(withGuide), summary(noGuide), summary(deprecatedGuide)], total: 3 })),
    detail: vi.fn(async (id) => detail(id === 'l901' ? withGuide : id === 'l902' ? noGuide : deprecatedGuide)),
  });
  const onAdd = vi.fn();
  render(
    <I18nProvider initial="vi">
      <ExerciseForm api={api} onAdd={onAdd} />
    </I18nProvider>,
  );

  const typeSelect = screen.getByLabelText('Chọn dạng bài');
  expect(within(typeSelect).getAllByRole('option', { name: 'Tô chữ' })).toHaveLength(1);
  fireEvent.change(typeSelect, { target: { value: 'trace' } });
  const select = screen.getByRole('combobox', { name: 'Chữ hoặc dấu cần tô' }) as HTMLSelectElement;
  expect(await within(select).findByRole('option', { name: 'f · l901' })).toBeTruthy();
  expect(within(select).queryByRole('option', { name: /l902/ })).toBeNull();
  expect(within(select).queryByRole('option', { name: /l903/ })).toBeNull();
  expect(within(select).getByRole('option', { name: 'a' })).toBeTruthy();

  fireEvent.change(select, { target: { value: 'l901' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm bài tập' }));
  expect(onAdd).toHaveBeenCalledWith({ type: 'traceLetter', letter: 'l901' });

  fireEvent.change(typeSelect, { target: { value: 'trace' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Chữ hoặc dấu cần tô' }), { target: { value: 'a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm bài tập' }));
  expect(onAdd).toHaveBeenLastCalledWith({ type: 'trace', glyph: 'a' });
});

it('chương chưa phát hành sau khi Đưa chương ra khỏi lộ trình hiện Xóa hẳn chương và báo rõ mục đang chặn', async () => {
  const course = entry('vi-a1', 'course', { id: 'vi-a1', unitIds: ['u901'] });
  const lPub = { id: 'u901l1', title: 'Bài đã phát hành', titleEn: 'Published', exercises: [] };
  const lDraft = { id: 'u901l2', title: 'Bài mới chưa phát hành', titleEn: 'Draft', exercises: [] };
  const unit = entry('u901', 'unit', {
    id: 'u901', level: 'A1', title: 'Chương thử', titleEn: 'Test unit', icon: '🌱', reviewed: true,
    lessons: [lPub, lDraft], testOut: [],
  });
  const deletionStatus = vi.fn()
    .mockResolvedValueOnce({ item: true, lessons: ['u901l2'], reason: 'in_use' as const, blockedBy: [{ from: 'vi-a1', to: 'u901', label: 'Khóa học' }] })
    .mockResolvedValueOnce({ item: true, lessons: ['u901l2'], reason: 'in_use' as const, blockedBy: [{ from: 'vi-a1', to: 'u901', label: 'Khóa học' }] })
    .mockResolvedValue({ item: true, lessons: ['u901l2'], blockedBy: [] });
  const deleteItem = vi.fn(async () => ({ removed: true as const }));
  const api = makeApi({
    detail: vi.fn(async (id) => detail(id === 'vi-a1' ? course : unit)),
    list: vi.fn(async () => ({ items: [summary(unit)], total: 1 })),
    deletionStatus,
    deleteItem,
    deleteLesson: vi.fn(async () => ({ removed: true as const })),
  });

  render(<UnitLessonPage api={api} roles={['reviewer']} initialUnitId="u901" />);
  // Bài đã phát hành không còn nút Xóa hẳn bài; bài chưa phát hành vẫn có.
  await screen.findByRole('button', { name: /^Bài đã phát hành\s/ });
  await waitFor(() => expect(deletionStatus).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Xóa hẳn bài' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Bài mới chưa phát hành\s/ }));
  expect(screen.getByRole('button', { name: 'Xóa hẳn bài' })).toBeTruthy();

  // Đưa chương ra khỏi lộ trình => xuất hiện nút Xóa hẳn chương (và không trùng ở cuối form).
  fireEvent.click(screen.getByRole('button', { name: 'Đưa chương ra khỏi lộ trình' }));
  expect(screen.getByText('Đang ẩn khỏi lộ trình')).toBeTruthy();
  const deleteUnitButtons = screen.getAllByRole('button', { name: 'Xóa hẳn chương' });
  expect(deleteUnitButtons).toHaveLength(1);
  fireEvent.click(deleteUnitButtons[0]);

  const blockedDialog = await screen.findByRole('dialog', { name: 'Xóa hẳn chương “Chương thử”?' });
  expect(blockedDialog.textContent).toContain('Khóa học (vi-a1)');
  expect((within(blockedDialog).getByRole('button', { name: 'Xác nhận xóa hẳn chương' }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(within(blockedDialog).getByRole('button', { name: 'Kiểm tra lại' }));
  await waitFor(() => expect((within(blockedDialog).getByRole('button', { name: 'Xác nhận xóa hẳn chương' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(blockedDialog).getByRole('button', { name: 'Xác nhận xóa hẳn chương' }));
  await waitFor(() => expect(deleteItem).toHaveBeenCalledWith('u901', unit.hash));
  expect(await screen.findByText('Đã xóa mục chưa phát hành khỏi kho.')).toBeTruthy();
});
