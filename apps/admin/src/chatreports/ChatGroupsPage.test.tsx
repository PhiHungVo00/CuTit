import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { I18nProvider } from '../i18n.js';
import { ChatGroupsPage } from './ChatGroupsPage.js';

describe('ChatGroupsPage', () => {
  it('hiện tên và số thành viên, đổi tên và chỉ xóa sau xác nhận', async () => {
    const group = { id: '11111111-1111-4111-8111-111111111111', title: 'Nhóm cũ', memberCount: 2 };
    const chatRenameGroup = vi.fn();
    const chatDeleteGroup = vi.fn();
    const client = {
      chatGroups: async () => ({ items: [group], nextCursor: null }),
      chatRenameGroup,
      chatDeleteGroup
    } as unknown as AdminClient;
    render(<I18nProvider initial="vi"><ChatGroupsPage client={client} /></I18nProvider>);
    expect(await screen.findByText(group.title)).toBeTruthy();
    expect(screen.getByText('2 thành viên')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đổi tên nhóm' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Tên nhóm' }), { target: { value: 'Nhóm mới' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tên nhóm' }));
    expect(await screen.findByText('Nhóm mới')).toBeTruthy();
    expect(chatRenameGroup).toHaveBeenCalledWith(group.id, { title: 'Nhóm mới' });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa nhóm' }));
    const dialog = screen.getByRole('dialog', { name: 'Xóa nhóm chat này?' });
    expect(dialog.textContent).toContain('Nhóm mới');
    expect(chatDeleteGroup).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa nhóm' }));
    expect(await screen.findByText('Chưa có nhóm chat đang hoạt động.')).toBeTruthy();
    expect(chatDeleteGroup).toHaveBeenCalledWith(group.id);
  });
});
