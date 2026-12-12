import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ContentListPage } from './ContentListPage';

it('tìm và chọn ảnh Fluent, rồi dùng một ảnh khác từ máy', async () => {
  const draft = {
    current: { id: 'm30', kind: 'media', doc: { id: 'm30' }, status: 'draft' },
    revisions: [], approved: null,
  };
  const api = {
    list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    detail: vi.fn().mockResolvedValue(draft),
    update: vi.fn(), create: vi.fn(), transition: vi.fn(),
    searchFluent: vi.fn().mockResolvedValue({ items: [{ fluentName: 'Cow' }] }),
    createFluent: vi.fn().mockResolvedValue(draft),
    uploadImage: vi.fn().mockResolvedValue(draft),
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
  fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
  expect(api.searchFluent).toHaveBeenCalledWith('cow');
  expect(api.createFluent).toHaveBeenCalledWith({ fluentName: 'Cow', altVi: 'Con bò', altEn: 'A cow' });
  unmount();

  render(<ContentListPage api={api} roles={['editor']} />);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }));
  describe();
  const image = new File(['png'], 'cow.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Tệp ảnh'), { target: { files: [image] } });
  fireEvent.change(screen.getByLabelText('Giấy phép'), { target: { value: 'CC0' } });
  const save = screen.getByRole('button', { name: 'Tạo bản nháp' });
  expect(save.hasAttribute('disabled')).toBe(true);
  fireEvent.change(screen.getByLabelText('Nguồn hoặc tác giả'), { target: { value: 'Ảnh của tôi' } });
  fireEvent.click(save);
  expect(api.uploadImage).toHaveBeenCalledWith(image, { altVi: 'Con bò', altEn: 'A cow', license: 'CC0', credit: 'Ảnh của tôi' });
});
