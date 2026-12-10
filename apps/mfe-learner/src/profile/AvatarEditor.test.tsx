import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvatarEditor } from './AvatarEditor';
import type { AuthDeps } from '../account/deps';

vi.mock('@vietlearning/api-client/avatar', () => ({ avatarUrl: vi.fn(async () => null), uploadAvatar: vi.fn(), removeAvatar: vi.fn() }));

const deps = (kind: 'account' | 'guest') => ({ session: async () => ({ info: async () => ({ userId: 'u1', kind }) }) }) as unknown as AuthDeps;

afterEach(cleanup);

describe('AvatarEditor', () => {
  it('khách: không hiện (khách không có bạn bè)', async () => {
    const { container } = render(<AvatarEditor deps={deps('guest')} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe('');
  });
  it('tài khoản thật: hiện nút chọn ảnh, chưa có ảnh thì chưa có nút xóa', async () => {
    render(<AvatarEditor deps={deps('account')} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Chọn ảnh|Choose photo/ })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Xóa ảnh|Remove photo/ })).toBeNull();
  });
});
