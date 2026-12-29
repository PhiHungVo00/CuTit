import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StaffPage } from './StaffPage';

it('opens an empty add form with a one-time code field and submits the new staff identifier', async () => {
  const client = {
    list: vi.fn().mockResolvedValue({ items: [] }),
    create: vi.fn().mockRejectedValue({ code: 'totp_invalid' }),
    update: vi.fn()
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
