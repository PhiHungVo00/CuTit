import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PublishPage } from './PublishPage';

const empty = { changedUnits: [], added: [], deprecated: [], excluded: [], errors: [], sharedChanged: false };

it('khóa phát hành khi có lỗi và mở mục cần sửa', async () => {
  const openItem = vi.fn();
  const api = {
    preview: vi.fn().mockResolvedValue({ ...empty, errors: [{ from: 'w801', to: 'm99', reason: 'broken_ref', itemId: 'w801', label: 'cà tím' }] }),
    history: vi.fn().mockResolvedValue({ items: [] }), publish: vi.fn(), rollback: vi.fn(),
  };
  render(<PublishPage api={api} canRollback={false} openItem={openItem} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mở mục cà tím' }));
  expect(openItem).toHaveBeenCalledWith('w801');
  expect((screen.getByRole('button', { name: 'Phát hành ngay' }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.publish).not.toHaveBeenCalled();
});

it('ẩn nút phát hành với người không phải owner khi bản phát hành đổi app_page', async () => {
  const api = {
    preview: vi.fn().mockResolvedValue({ ...empty, appPagesChanged: true }),
    history: vi.fn().mockResolvedValue({ items: [] }), publish: vi.fn(), rollback: vi.fn(),
  };
  const { rerender } = render(<PublishPage api={api} canRollback={false} openItem={vi.fn()} />);
  await screen.findByText('Chưa có bản phát hành');
  expect(screen.queryByRole('button', { name: 'Phát hành ngay' })).toBeNull();

  rerender(<PublishPage api={api} canRollback={true} openItem={vi.fn()} />);
  expect(await screen.findByRole('button', { name: 'Phát hành ngay' })).toBeTruthy();
});
