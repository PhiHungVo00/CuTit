import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import type { ContentEntry, StaffRoleValue } from '@vietlearning/contracts/api';
import { ItemEditor } from './ItemEditor';
import type { ContentApi } from './api';

const HASH = 'a'.repeat(64);
const entry: ContentEntry = {
  id: 'w800', kind: 'word', rev: 2, status: 'draft', origin: 'manual', hash: HASH,
  doc: { id: 'w800', vi: 'cà', en: 'eggplant', reviewed: false },
  editedAt: '2026-12-12T00:00:00.000Z', editedByShort: 'editor',
  reviewedAt: null, reviewedByShort: null, rejectReason: null, deprecated: false,
};
const save = vi.fn(async () => ({ current: entry, approved: null, revisions: [entry] }));
const makeApi = (deprecate: ContentApi['deprecate'] = vi.fn()) => ({
  list: vi.fn(async () => ({
    items: [{ ...entry, id: 'm800', kind: 'media' as const, label: 'Quả cà', hasApproved: false }], total: 1,
  })),
  detail: vi.fn(), create: vi.fn(), update: save, transition: vi.fn(), deprecate,
  searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(),
  previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
  audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
});
const api = makeApi();
const open = (status: ContentEntry['status'] = 'draft', roles: readonly StaffRoleValue[] = ['editor'], over: Partial<ContentEntry> = {}, customApi: ContentApi = api, onSaved = vi.fn(), onRemoved = vi.fn()) => {
  const current = { ...entry, status, ...over };
  render(
    <ItemEditor api={customApi} roles={roles} kind={current.kind}
      detail={{ current, approved: status === 'approved' ? current : null, revisions: [current] }} onSaved={onSaved} onRemoved={onRemoved} />,
  );
  return current;
};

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
  expect(save).toHaveBeenCalledWith('w800', { ...entry.doc as object, image: 'm800' }, 2, HASH);
});

it('chỉ người có quyền duyệt mới thấy nút Ngừng dùng ở mục đã duyệt chưa ngừng dùng', () => {
  open('approved', ['editor']);
  expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();
  cleanup();

  const second = open('draft', ['reviewer']);
  void second;
  expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();

  const third = render(
    <ItemEditor api={api} roles={['reviewer']} kind="word"
      detail={{ current: { ...entry, status: 'approved', deprecated: true }, approved: { ...entry, status: 'approved', deprecated: true }, revisions: [] }}
      onSaved={vi.fn()} />,
  );
  expect(within(third.container).queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();
});

it('ngừng dùng trả { removed: true }: cần xác nhận, gọi onRemoved và ẩn form', async () => {
  const deprecate = vi.fn(async () => ({ removed: true as const }));
  const onRemoved = vi.fn();
  open('approved', ['reviewer'], {}, makeApi(deprecate), vi.fn(), onRemoved);

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  const dialog = screen.getByRole('dialog', { name: 'Ngừng dùng mục này?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
  expect(deprecate).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));

  await waitFor(() => expect(deprecate).toHaveBeenCalledWith('w800', HASH));
  expect(onRemoved).toHaveBeenCalledWith('w800');
  expect(await screen.findByText('Đã xóa mục chưa phát hành khỏi kho.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull();
});

it('ngừng dùng trả { removed: false, entry }: đánh dấu ngừng dùng, cập nhật bản và khóa sửa', async () => {
  const deprecatedEntry: ContentEntry = { ...entry, status: 'approved', deprecated: true };
  const deprecate = vi.fn(async () => ({ removed: false as const, entry: deprecatedEntry }));
  const onSaved = vi.fn();
  open('approved', ['reviewer'], {}, makeApi(deprecate), onSaved);

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));

  await waitFor(() => expect(deprecate).toHaveBeenCalledWith('w800', HASH));
  expect(await screen.findByText('Đã đánh dấu ngừng dùng. Mục sẽ được bỏ khỏi bản phát hành tiếp theo.')).toBeTruthy();
  expect(screen.getByText('Đã ngừng dùng')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull();
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ current: deprecatedEntry, approved: deprecatedEntry }));
});

it('ngừng dùng mục đã phát hành đang có bản nháp: gửi hash bản nháp, giữ bản nháp hiển thị và khóa sửa/gửi', async () => {
  const approvedHash = 'b'.repeat(64);
  const draftEntry: ContentEntry = { ...entry, rev: 3, status: 'draft', hash: HASH, doc: { id: 'w800', vi: 'cà bản nháp', en: 'draft eggplant', reviewed: false } };
  const approvedEntry: ContentEntry = { ...entry, rev: 2, status: 'approved', hash: approvedHash, doc: { id: 'w800', vi: 'cà đã duyệt', en: 'approved eggplant', reviewed: true } };
  const deprecate = vi.fn(async () => ({ removed: false as const, entry: { ...draftEntry, deprecated: true } }));
  const onSaved = vi.fn();
  render(
    <ItemEditor api={makeApi(deprecate)} roles={['reviewer']} kind="word"
      detail={{ current: draftEntry, approved: approvedEntry, revisions: [draftEntry, approvedEntry] }}
      onSaved={onSaved} />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));

  await waitFor(() => expect(deprecate).toHaveBeenCalledWith('w800', HASH));
  expect(await screen.findByText('Đã ngừng dùng')).toBeTruthy();
  expect((screen.getByLabelText('Tiếng Việt') as HTMLInputElement).value).toBe('cà bản nháp');
  expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Gửi duyệt' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull();
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({
    current: { ...draftEntry, deprecated: true },
    approved: { ...approvedEntry, deprecated: true },
  }));
});

it('ngừng dùng trả 409 stale: hiện lỗi và nút Tải bản mới nhất', async () => {
  const deprecate = vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'stale', 409, 'stale'));
  open('approved', ['reviewer'], {}, makeApi(deprecate));

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));

  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tải bản mới nhất' })).toBeTruthy();
});

it('ngừng dùng gặp lỗi in_use: hiện thông báo dễ hiểu', async () => {
  const deprecate = vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'in_use', 409, 'in_use'));
  open('approved', ['reviewer'], {}, makeApi(deprecate));

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));

  expect((await screen.findByRole('alert')).textContent).toContain('Mục này đang được mục khác dùng');
});

it('chỉ hiện nút Tải bản mới nhất khi lỗi stale hoặc bad_state và hỏi trước khi bỏ chữ chưa lưu', async () => {
  const brokenApi = {
    ...makeApi(),
    update: vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'broken_ref', 422, 'broken_ref')),
  };
  open('draft', ['editor'], {}, brokenApi);
  fireEvent.change(screen.getByLabelText('Tiếng Việt'), { target: { value: 'cà chua' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Tải bản mới nhất' })).toBeNull();
  cleanup();

  const fresh: ContentEntry = { ...entry, rev: 3, doc: { id: 'w800', vi: 'cà mới', en: 'eggplant', reviewed: false } };
  const staleApi = {
    ...makeApi(),
    update: vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'stale', 409, 'stale')),
    detail: vi.fn(async () => ({ current: fresh, approved: null, revisions: [fresh] })),
  };
  open('draft', ['editor'], {}, staleApi);
  fireEvent.change(screen.getByLabelText('Tiếng Việt'), { target: { value: 'đang sửa dở' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Tải bản mới nhất' }));
  expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
  expect((screen.getByLabelText('Tiếng Việt') as HTMLInputElement).value).toBe('đang sửa dở');
  expect(staleApi.detail).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Tải bản mới nhất' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
  expect(await screen.findByText('Đã tải bản mới nhất.')).toBeTruthy();
  expect((screen.getByLabelText('Tiếng Việt') as HTMLInputElement).value).toBe('cà mới');
  cleanup();

  // bad_state khi chưa sửa dở -> tải thẳng không hỏi
  const badStateApi = {
    ...makeApi(),
    transition: vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'bad_state', 409, 'bad_state')),
    detail: vi.fn(async () => ({ current: fresh, approved: null, revisions: [fresh] })),
  };
  open('draft', ['editor'], {}, badStateApi);
  fireEvent.click(screen.getByRole('button', { name: 'Gửi duyệt' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Tải bản mới nhất' }));
  expect(screen.queryByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeNull();
  expect(await screen.findByText('Đã tải bản mới nhất.')).toBeTruthy();
});

it('hiện đúng câu báo cho lưu, gửi duyệt, owner tự duyệt và trả về', async () => {
  const draftEntry: ContentEntry = { ...entry, status: 'draft' };
  const reviewEntry: ContentEntry = { ...entry, status: 'in_review' };
  const approvedEntry: ContentEntry = { ...entry, status: 'approved' };
  const rejectedEntry: ContentEntry = { ...entry, status: 'rejected', rejectReason: 'Chưa rõ' };
  const workflowApi = {
    ...makeApi(),
    update: vi.fn(async () => ({ current: draftEntry, approved: null, revisions: [draftEntry] })),
    transition: vi.fn(async (_id: string, action: 'submit' | 'approve' | 'reject') => {
      const next = action === 'submit' ? reviewEntry : action === 'approve' ? approvedEntry : rejectedEntry;
      return { current: next, approved: action === 'approve' ? next : null, revisions: [next] };
    }),
  };
  open('draft', ['owner'], {}, workflowApi);

  fireEvent.change(screen.getByLabelText('Tiếng Việt'), { target: { value: 'cà tím' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  expect(await screen.findByText('Đã lưu bản chỉnh sửa.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Gửi duyệt' }));
  expect(await screen.findByText('Đã gửi duyệt.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  expect(await screen.findByText('Đã duyệt.')).toBeTruthy();
  cleanup();

  open('in_review', ['owner'], {}, workflowApi);
  fireEvent.click(screen.getByRole('button', { name: 'Trả về' }));
  fireEvent.change(screen.getByLabelText('Lý do trả về'), { target: { value: 'Chưa rõ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả về' }));
  expect(await screen.findByText('Đã trả về.')).toBeTruthy();
});

it('tiêu đề trình soạn câu luôn ưu tiên câu tiếng Việt từ tokens', () => {
  const sentence: ContentEntry = {
    ...entry,
    id: 'cs1',
    kind: 'sentence',
    doc: {
      id: 'cs1', topic: 'chào', level: 1, translation: 'Hello teacher',
      tokens: [{ text: 'cô', tag: 'n' }, { text: 'Chào', tag: 'v' }],
      accepted: [[1, 0]],
    },
  };
  render(
    <ItemEditor api={makeApi()} roles={['editor']} kind="sentence" title="Hello teacher"
      detail={{ current: sentence, approved: null, revisions: [sentence] }} onSaved={vi.fn()} />,
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Chào cô' })).toBeTruthy();
});

it('tạo từ mới trùng tiếng Việt (NFC, hoa thường, khoảng trắng thừa): cảnh báo kèm nút mở, vẫn cho tạo', async () => {
  const createdWord: ContentEntry = { ...entry, id: 'w805', doc: { id: 'w805', vi: 'cà tím', en: 'purple', reviewed: false } };
  const onOpenItem = vi.fn();
  const customApi: ContentApi = {
    ...makeApi(),
    list: vi.fn(async () => ({
      items: [
        { ...entry, id: 'w801', label: 'Cà   tím', hasApproved: true },
        { ...entry, id: 'w802', label: 'cá tím', hasApproved: true },
      ],
      total: 2,
    })),
    create: vi.fn(async () => ({ current: createdWord, approved: null, revisions: [createdWord] })),
  };
  render(<ItemEditor api={customApi} roles={['editor']} kind="word" onSaved={vi.fn()} onOpenItem={onOpenItem} />);

  fireEvent.change(screen.getByLabelText('Tiếng Việt'), { target: { value: '  ca\u0300   ti\u0301m ' } });
  fireEvent.change(screen.getByLabelText('Tiếng Anh'), { target: { value: 'purple' } });

  expect(await screen.findByText('Đã có w801')).toBeTruthy();
  expect(screen.queryByText('Đã có w802')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Mở w801' }));
  expect(onOpenItem).toHaveBeenCalledWith('w801');

  const createBtn = screen.getByRole('button', { name: 'Tạo bản nháp' }) as HTMLButtonElement;
  expect(createBtn.disabled).toBe(false);
  fireEvent.click(createBtn);
  await waitFor(() => expect(customApi.create).toHaveBeenCalledTimes(1));
});

it('dùng GET /items/:id/deletion thay vì đoán !saved?.approved', async () => {
  const deleteItem = vi.fn(async () => ({ removed: true as const }));
  const onRemoved = vi.fn();
  const approvedUnpublishedApi: ContentApi = {
    ...makeApi(),
    deletionStatus: vi.fn(async () => ({ item: true, lessons: [], blockedBy: [] })),
    deleteItem,
  };
  open('approved', ['reviewer'], {}, approvedUnpublishedApi, vi.fn(), onRemoved);
  fireEvent.click(await screen.findByRole('button', { name: 'Xóa hẳn' }));
  const confirm = within(screen.getByRole('dialog', { name: 'Xóa hẳn mục này?' })).getByRole('button', { name: 'Xác nhận xóa hẳn' }) as HTMLButtonElement;
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(confirm);
  await waitFor(() => expect(deleteItem).toHaveBeenCalledWith('w800', HASH));
  expect(onRemoved).toHaveBeenCalledWith('w800');
  cleanup();

  const draftPublishedApi: ContentApi = {
    ...makeApi(),
    deletionStatus: vi.fn(async () => ({ item: false, lessons: [], reason: 'published' as const })),
  };
  open('draft', ['reviewer'], {}, draftPublishedApi);
  expect(await screen.findByRole('button', { name: 'Ngừng dùng' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xóa hẳn' })).toBeNull();
});

it('mục đã ngừng dùng chỉ hiện nút Dùng lại cho reviewer/owner và gọi api.restore', async () => {
  const deprecatedEntry: ContentEntry = { ...entry, status: 'approved', deprecated: true };
  const restoredEntry: ContentEntry = { ...deprecatedEntry, deprecated: false };
  const restore = vi.fn(async () => ({ current: restoredEntry, approved: restoredEntry, revisions: [restoredEntry] }));
  const onSaved = vi.fn();
  const restoreApi: ContentApi = { ...makeApi(), restore };

  render(
    <ItemEditor api={restoreApi} roles={['editor']} kind="word"
      detail={{ current: deprecatedEntry, approved: deprecatedEntry, revisions: [deprecatedEntry] }} onSaved={onSaved} />,
  );
  expect(screen.queryByRole('button', { name: 'Dùng lại' })).toBeNull();
  cleanup();

  render(
    <ItemEditor api={restoreApi} roles={['reviewer']} kind="word"
      detail={{ current: deprecatedEntry, approved: deprecatedEntry, revisions: [deprecatedEntry] }} onSaved={onSaved} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Dùng lại' }));
  const dialog = screen.getByRole('dialog', { name: 'Dùng lại mục này?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận dùng lại' }));
  await waitFor(() => expect(restore).toHaveBeenCalledWith('w800', HASH));
  expect(await screen.findByText('Đã đánh dấu dùng lại. Mục sẽ được đưa lại vào bản phát hành tiếp theo.')).toBeTruthy();
  expect(screen.queryByText('Đã ngừng dùng')).toBeNull();
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ current: restoredEntry }));
});
