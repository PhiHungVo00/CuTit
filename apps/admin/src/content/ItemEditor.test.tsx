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
const open = (status: ContentEntry['status'] = 'draft', roles: readonly StaffRoleValue[] = ['editor'], over: Partial<ContentEntry> = {}, customApi = api, onSaved = vi.fn(), onRemoved = vi.fn()) => {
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

  await waitFor(() => expect(deprecate).toHaveBeenCalledWith('w800'));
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

  await waitFor(() => expect(deprecate).toHaveBeenCalledWith('w800'));
  expect(await screen.findByText('Đã đánh dấu ngừng dùng. Mục sẽ được bỏ khỏi bản phát hành tiếp theo.')).toBeTruthy();
  expect(screen.getByText('Đã ngừng dùng')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull();
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ current: deprecatedEntry, approved: deprecatedEntry }));
});

it('ngừng dùng gặp lỗi in_use: hiện thông báo dễ hiểu', async () => {
  const deprecate = vi.fn().mockRejectedValueOnce(new AdminRequestError('invalid-request', 'in_use', 409, 'in_use'));
  open('approved', ['reviewer'], {}, makeApi(deprecate));

  fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));

  expect((await screen.findByRole('alert')).textContent).toContain('Mục này đang được mục khác dùng');
});
