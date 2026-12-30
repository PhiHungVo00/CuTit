import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import type { AuthoringContentEntry as ContentEntry } from '@vietlearning/contracts/api';
import { UnitSchema } from '@vietlearning/contracts/course';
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

it('danh sách bài tập hiện chữ tiếng Việt kèm mã nhỏ, cache theo mã và fallback khi lỗi', async () => {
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
  const word = entry('w1', 'word', { id: 'w1', vi: 'xin chào', en: 'hello', reviewed: true });
  const sentence = entry('cs1', 'sentence', {
    id: 'cs1', topic: 'chào', level: 1, translation: 'Hello teacher',
    tokens: [{ text: 'cô', tag: 'n' }, { text: 'Chào', tag: 'v' }], accepted: [[1, 0]],
  });
  const dialect = entry('d1', 'dialect_entry', { id: 'd1', north: 'dứa', central: 'thơm', south: 'khóm', meaning: 'pineapple' });
  const detailMock = vi.fn(async (id: string) => {
    if (id === 'vi-a1') return detail(course);
    if (id === 'u1') return detail(unit);
    if (id === 'w1') return detail(word);
    if (id === 'cs1') return detail(sentence);
    if (id === 'd1') return detail(dialect);
    throw new Error('not found');
  });
  const api = makeApi({ detail: detailMock, list: vi.fn(async () => ({ items: [summary(unit)], total: 1 })) });

  render(<UnitLessonPage api={api} roles={['editor']} initialUnitId="u1" />);
  expect(await screen.findByText('Chào cô')).toBeTruthy();
  expect(screen.getAllByText('xin chào')).toHaveLength(2);
  expect(screen.getByText('dứa → khóm')).toBeTruthy();
  expect(screen.getByText('w-missing')).toBeTruthy();
  expect(detailMock.mock.calls.filter(([id]) => id === 'w1')).toHaveLength(1);
  expect(detailMock.mock.calls.filter(([id]) => id === 'w-missing')).toHaveLength(1);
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
