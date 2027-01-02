import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StaffPage } from './StaffPage';

it('opens an empty add form with a one-time code field and submits the new staff identifier', async () => {
  const client = {
    list: vi.fn().mockResolvedValue({ items: [] }),
    create: vi.fn().mockRejectedValue({ code: 'totp_invalid' }),
    update: vi.fn(),
    remove: vi.fn()
  };
  render(<StaffPage client={client} />);
  await screen.findByText('Chưa có tài khoản nhân viên.');

  fireEvent.click(screen.getByRole('button', { name: 'Thêm nhân viên' }));
  const staffLogin = screen.getByLabelText('Tên đăng nhập') as HTMLInputElement;
  const code = screen.getByLabelText(/^Mã TOTP 6 số của bạn/) as HTMLInputElement;
  expect(staffLogin.value).toBe('');
  expect(staffLogin.autocomplete).toBe('off');
  expect(code.value).toBe('');
  expect(code.type).toBe('text');
  expect(code.autocomplete).toBe('one-time-code');
  expect(code.form?.querySelector('input[type="password"]')).toBeNull();

  fireEvent.change(staffLogin, { target: { value: 'fixture_staff' } });
  fireEvent.change(code, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
  await waitFor(() => expect(client.create).toHaveBeenCalledWith({
    username: 'fixture_staff', role: 'support', code: '123456'
  }));
  await screen.findByRole('alert');
  expect(code.value).toBe('');

  fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
  fireEvent.click(screen.getByRole('button', { name: 'Thêm nhân viên' }));
  expect((screen.getByLabelText('Tên đăng nhập') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText(/^Mã TOTP 6 số của bạn/) as HTMLInputElement).value).toBe('');
});

it('shows delete only for non-self non-owner staff and requires TOTP inside confirmation dialog', async () => {
  const self = { id: 'self-id', username: 'owner.me', email: null, roles: ['owner' as const], disabled: false, totpConfirmed: true, isSelf: true };
  const otherOwner = { id: 'owner-2', username: 'owner.two', email: null, roles: ['owner' as const], disabled: false, totpConfirmed: true, isSelf: false };
  const staffMember = { id: 'staff-1', username: 'nv.ho.tro', email: null, roles: ['support' as const], disabled: false, totpConfirmed: false, isSelf: false };
  const client = {
    list: vi.fn()
      .mockResolvedValueOnce({ items: [self, otherOwner, staffMember] })
      .mockResolvedValueOnce({ items: [self, otherOwner] }),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn().mockResolvedValue({ id: staffMember.id, deleted: true })
  };

  render(<StaffPage client={client} />);
  await screen.findByText('nv.ho.tro');

  expect(screen.queryByRole('button', { name: 'Xóa owner.me' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Xóa owner.two' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Xóa nv.ho.tro' }));
  expect(client.remove).not.toHaveBeenCalled();
  const dialog = screen.getByRole('dialog', { name: 'Xóa tài khoản nhân viên?' });
  expect(within(dialog).getByText('Xóa tài khoản nhân viên?')).toBeTruthy();

  const code = within(dialog).getByLabelText(/^Mã TOTP 6 số của bạn/) as HTMLInputElement;
  fireEvent.change(code, { target: { value: '654321' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa tài khoản nhân viên' }));

  await waitFor(() => expect(client.remove).toHaveBeenCalledWith(staffMember.id, { code: '654321' }));
  expect(await screen.findByText('Đã xóa tài khoản nhân viên.')).toBeTruthy();
});
