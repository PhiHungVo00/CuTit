import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ContentEntry, StaffRoleValue } from '@vietlearning/contracts/api';
import { ItemEditor } from './ItemEditor';

const HASH = 'a'.repeat(64);
const mediaEntry: ContentEntry = {
  id: 'm800', kind: 'media', rev: 2, status: 'draft', origin: 'manual', hash: HASH,
  doc: { id: 'm800', kind: 'image', source: 'other', altVi: 'Quả cà', altEn: 'Eggplant', reviewed: false },
  editedAt: '2026-12-12T00:00:00.000Z', editedByShort: 'editor',
  reviewedAt: null, reviewedByShort: null, rejectReason: null, deprecated: false,
};
const makeApi = () => ({
  list: vi.fn(),
  detail: vi.fn(),
  create: vi.fn(),
  update: vi.fn(async () => ({ current: mediaEntry, approved: null, revisions: [mediaEntry] })),
  transition: vi.fn(),
  deprecate: vi.fn(),
  searchFluent: vi.fn(),
  createFluent: vi.fn(),
  uploadImage: vi.fn(),
  previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
  audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
});
const open = (
  status: ContentEntry['status'],
  roles: readonly StaffRoleValue[] = ['editor'],
  over: Partial<ContentEntry> = {},
) => {
  const current: ContentEntry = { ...mediaEntry, status, ...over };
  render(
    <ItemEditor api={makeApi()} roles={roles} kind="media"
      detail={{ current, approved: status === 'approved' ? current : null, revisions: [current] }} onSaved={vi.fn()} />,
  );
  return current;
};
const btn = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

it('tranh in_review có thay đổi chưa lưu: tắt nút Duyệt và Trả về', () => {
  open('in_review', ['reviewer']);
  expect(btn('Duyệt').disabled).toBe(false);
  expect(btn('Trả về').disabled).toBe(false);

  fireEvent.change(screen.getByLabelText('Mô tả ảnh tiếng Việt'), { target: { value: 'Quả cà tím' } });

  expect(btn('Duyệt').disabled).toBe(true);
  expect(btn('Trả về').disabled).toBe(true);
  expect(btn('Lưu').disabled).toBe(false);
});

it('tranh in_review mở khung trả về rồi sửa ô: tắt nút Xác nhận trả về', () => {
  open('in_review', ['reviewer']);
  fireEvent.click(btn('Trả về'));
  fireEvent.change(screen.getByLabelText('Lý do trả về'), { target: { value: 'Ảnh chưa rõ' } });
  expect(btn('Xác nhận trả về').disabled).toBe(false);

  fireEvent.change(screen.getByLabelText('Mô tả ảnh tiếng Việt'), { target: { value: 'Quả cà tím' } });

  expect(btn('Duyệt').disabled).toBe(true);
  expect(btn('Trả về').disabled).toBe(true);
  expect(btn('Xác nhận trả về').disabled).toBe(true);
});

it('tranh draft chưa sửa gì: tắt nút Lưu, sửa rồi mới bật', () => {
  open('draft', ['editor']);
  expect(btn('Lưu').disabled).toBe(true);

  fireEvent.change(screen.getByLabelText('Mô tả ảnh tiếng Việt'), { target: { value: 'Quả cà tím' } });

  expect(btn('Lưu').disabled).toBe(false);
});

it('tranh in_review chưa sửa gì: tắt nút Lưu', () => {
  open('in_review', ['reviewer']);
  expect(btn('Lưu').disabled).toBe(true);
  expect(btn('Duyệt').disabled).toBe(false);
  expect(btn('Trả về').disabled).toBe(false);

  fireEvent.change(screen.getByLabelText('Mô tả ảnh tiếng Việt'), { target: { value: 'Quả cà tím' } });

  expect(btn('Lưu').disabled).toBe(false);
});

it('tranh rejected chưa sửa gì: vẫn bật nút Lưu', () => {
  open('rejected', ['editor'], { rejectReason: 'Ảnh mờ' });
  expect(btn('Lưu').disabled).toBe(false);
});
