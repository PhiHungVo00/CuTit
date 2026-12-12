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
