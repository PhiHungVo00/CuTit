import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StationsPage } from './StationsPage';

const token = 'bct_st_' + 'a'.repeat(43);
const active = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Máy nhóm',
  createdAt: '2026-12-12T00:00:00.000Z', lastUsedAt: null, revokedAt: null,
};

it('tạo trạm: hiện mã một lần kèm cảnh báo và nút sao chép', async () => {
  const api = {
    list: vi.fn(async () => ({ items: [] })),
    create: vi.fn(async (name: string) => ({ ...active, id: '22222222-2222-4222-8222-222222222222', name, token })),
    revoke: vi.fn(),
  };
  render(<StationsPage api={api} />);
  expect(await screen.findByText('Chưa có trạm dựng âm thanh nào.')).toBeTruthy();

  fireEvent.change(screen.getByLabelText('Tên trạm (ví dụ: Máy nhóm)'), { target: { value: 'Máy nhóm' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tạo trạm' }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith('Máy nhóm'));
  expect(await screen.findByText(token)).toBeTruthy();
  expect(screen.getByText('Mã trạm chỉ hiện một lần này.')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Sao chép mã trạm/ })).toBeTruthy();
});

it('danh sách hiện lần cuối hoạt động; thu hồi phải xác nhận mới gọi API', async () => {
  const api = {
    list: vi.fn(async () => ({ items: [active] })),
    create: vi.fn(),
    revoke: vi.fn(async () => ({ ...active, revokedAt: '2026-12-13T00:00:00.000Z' })),
  };
  render(<StationsPage api={api} />);
  expect(await screen.findByText('Máy nhóm')).toBeTruthy();
  expect(screen.getByText('Chưa hoạt động lần nào.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Thu hồi trạm Máy nhóm' }));
  expect(await screen.findByText('Thu hồi trạm Máy nhóm?')).toBeTruthy();
  expect(api.revoke).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận thu hồi' }));
  await waitFor(() => expect(api.revoke).toHaveBeenCalledWith(active.id));
});
