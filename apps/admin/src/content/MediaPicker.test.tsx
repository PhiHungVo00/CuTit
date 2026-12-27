import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ContentListPage } from './ContentListPage';

it('tìm và chọn ảnh Fluent, rồi dùng một ảnh khác từ máy', async () => {
  const current = { id: 'm30', kind: 'media', doc: { id: 'm30', kind: 'image', altVi: 'Con bò', altEn: 'A cow', reviewed: true }, status: 'approved' };
  const saved = { current, revisions: [], approved: current };
  const api = {
    list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    detail: vi.fn().mockResolvedValue(saved),
    update: vi.fn(), create: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
    searchFluent: vi.fn().mockResolvedValue({ items: [{ fluentName: 'Cow' }] }),
    createFluent: vi.fn().mockResolvedValue(saved),
    uploadImage: vi.fn().mockResolvedValue(saved),
    previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
    audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
  };
  const { unmount } = render(<ContentListPage api={api} roles={['editor']} />);
  const open = () => fireEvent.change(screen.getByLabelText('Soạn mục mới'), { target: { value: 'media' } });
  const describe = () => {
    fireEvent.change(screen.getByLabelText('Mô tả ảnh tiếng Việt'), { target: { value: 'Con bò' } });
    fireEvent.change(screen.getByLabelText('Mô tả ảnh tiếng Anh'), { target: { value: 'A cow' } });
  };
  open();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm tranh Fluent' }), { target: { value: 'cow' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Cow' }));
  describe();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu tranh' }));
  expect(api.searchFluent).toHaveBeenCalledWith('cow');
  expect(api.createFluent).toHaveBeenCalledWith({ fluentName: 'Cow', altVi: 'Con bò', altEn: 'A cow' });
  await screen.findByText('Đã duyệt', { selector: '.badge' });
  expect(screen.queryByRole('button', { name: 'Gửi duyệt' })).toBeNull();
  unmount();

  render(<ContentListPage api={api} roles={['editor']} />);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }));
  describe();
  const image = new File(['png'], 'cow.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Tệp ảnh'), { target: { files: [image] } });
  expect(screen.queryByLabelText('Giấy phép')).toBeNull();
  expect(screen.queryByLabelText('Nguồn hoặc tác giả')).toBeNull();
  const save = screen.getByRole('button', { name: 'Lưu tranh' });
  fireEvent.click(save);
  expect(api.uploadImage).toHaveBeenCalledWith(image, { altVi: 'Con bò', altEn: 'A cow' });
  await screen.findByText('Đã duyệt', { selector: '.badge' });
});
