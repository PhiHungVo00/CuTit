import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { UsersPage } from './UsersPage.js';

afterEach(cleanup);
const ID = '11111111-1111-4111-8111-111111111111';
const item = { id: ID, kind: 'account', status: 'active', username: 'mai.le', handle: null as string | null, displayName: 'Mai', createdAt: '2026-11-26T01:00:00.000Z', lastActiveAt: null, chatRestricted: false };
const detail = { ...item, deleteAt: null, lock: null, identities: [], level: 1, activeSessions: 0, xp: 10, lessonsCompleted: 0, activeDays: 1, friends: 0, feedbackCount: 0, reportsAgainst: 0, chatRestriction: null as null | { until: string | null; reason: string; createdAt: string } };
const locked = { ...detail, status: 'locked', lock: { at: '2026-12-25T01:00:00.000Z', reason: 'quấy rối' } };

function fake() {
  return {
    users: vi.fn(async () => ({ items: [item], nextCursor: null as string | null })),
    user: vi.fn(async () => detail),
    createUser: vi.fn(async () => ({ id: ID, backupCode: 'AAAA-BBBB-CCCC-DDDD' })),
    deleteUser: vi.fn(async () => {}),
    lockUser: vi.fn(async () => locked),
    unlockUser: vi.fn(async () => detail),
    chatLift: vi.fn(async () => ({ lifted: 1 })),
    userAvatarUrl: vi.fn(async () => ({ url: 'https://gw.test/admin/v1/blob?k=a', expiresAt: '2026-12-29T01:00:00.000Z' })),
    removeUserAvatar: vi.fn(async (): Promise<unknown> => detail),
    resetUserName: vi.fn(async (): Promise<unknown> => detail),
    resetUserHandle: vi.fn(async () => detail),
    sendProfileNotice: vi.fn(async (): Promise<unknown> => detail)
  };
}
function Toggle() {
  const { toggle } = useI18n();
  return <button onClick={toggle}>đổi</button>;
}
const view = (api = fake(), roles: StaffRoleValue[] = ['owner']) => {
  render(<I18nProvider initial="vi"><Toggle /><UsersPage client={api as unknown as AdminClient} roles={roles} /></I18nProvider>);
  return api;
};
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const open = () => click(/^Mai/);
const search = (value: string) => {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
  fireEvent.submit(screen.getByRole('search'));
};

describe('UsersPage', () => {
  it('chủ app tạo tài khoản và nhận mã dự phòng một lần', async () => {
    const api = view();
    await click('Tạo tài khoản người học');
    const form = (await screen.findByLabelText('Mật khẩu ban đầu')).closest('form')!;
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'nguoi.hoc' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu ban đầu'), { target: { value: 'test-password' } });
    fireEvent.submit(form);
    expect(await screen.findByText('AAAA-BBBB-CCCC-DDDD')).toBeTruthy();
    expect(api.createUser).toHaveBeenCalledWith('nguoi.hoc', 'test-password');
    expect(screen.queryByLabelText('Mật khẩu ban đầu')).toBeNull();
  });

  it('chủ app xác nhận xóa người học với đủ 6 chữ số', async () => {
    const api = view();
    await open();
    await click('Xóa tài khoản người học');
    const dialog = screen.getByRole('dialog', { name: 'Xóa tài khoản người học?' });
    expect(within(dialog).getByText(/Tài khoản Mai và dữ liệu liên quan/)).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Xóa tài khoản vĩnh viễn' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.deleteUser).not.toHaveBeenCalled();
    api.users.mockResolvedValue({ items: [], nextCursor: null });
    fireEvent.change(within(dialog).getByLabelText('Mã 6 số từ ứng dụng xác thực'), { target: { value: '012345' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa tài khoản vĩnh viễn' }));
    expect(await screen.findByText('Đã xóa tài khoản người học.')).toBeTruthy();
    expect(api.deleteUser).toHaveBeenCalledWith(ID, '012345');
    expect(screen.queryByRole('heading', { name: 'Mai' })).toBeNull();
  });
  it.each(['owner', 'support'] as const)('đặt lại tên bạn bè chỉ dành cho chủ app (%s)', async (role) => {
    const api = fake();
    api.user.mockResolvedValueOnce({ ...detail, handle: 'tenvicu' });
    view(api, [role]);
    await open();
    await screen.findByText('tenvicu');
    if (role === 'support') {
      expect(screen.queryByRole('button', { name: 'Đặt lại tên bạn bè' })).toBeNull();
      return;
    }
    await click('Đặt lại tên bạn bè');
    expect(api.resetUserHandle).not.toHaveBeenCalled();
    await click('Xác nhận đặt lại tên bạn bè');
    expect(await screen.findByText('Đã đặt lại tên bạn bè.')).toBeTruthy();
    expect(api.resetUserHandle).toHaveBeenCalledWith(ID);
    expect(screen.queryByText('tenvicu')).toBeNull();
  });

  it('tìm chỉ khi bấm; một ký tự thì báo tại chỗ, không gọi API', async () => {
    const api = view();
    await screen.findByText('Mai');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ma' } });
    expect(api.users).toHaveBeenCalledTimes(1);
    search('m');
    expect(screen.getByRole('alert').textContent).toContain('ít nhất 2 ký tự');
    expect(api.users).toHaveBeenCalledTimes(1);
    search(' mai ');
    await waitFor(() => expect(api.users).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'mai' })));
  });

  it('tải thêm lỗi: giữ danh sách, thử lại đúng trang đó', async () => {
    const api = fake();
    api.users.mockResolvedValueOnce({ items: [item], nextCursor: 'c2' }).mockRejectedValueOnce(new Error('x'));
    view(api);
    await click('Tải thêm');
    await screen.findByRole('alert');
    expect(screen.getByText('Mai')).toBeTruthy();
    await click('Thử lại');
    await waitFor(() => expect(api.users).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'c2' })));
  });

  it('khóa qua hai bước, lý do bắt buộc; rồi mở khóa', async () => {
    const api = view();
    await open();
    await click('Khóa tài khoản');
    await click('Tiếp tục');
    expect((await screen.findByRole('alert')).textContent).toContain('3 đến 500');
    fireEvent.change(screen.getByLabelText(/^Lý do khóa/), { target: { value: '  quấy rối ' } });
    await click('Tiếp tục');
    expect(api.lockUser).not.toHaveBeenCalled();
    await click('Khóa tài khoản này');
    expect(await screen.findByText('Đã khóa tài khoản.')).toBeTruthy();
    expect(api.lockUser).toHaveBeenCalledWith(ID, 'quấy rối');
    await click('Mở khóa tài khoản');
    await click('Xác nhận mở khóa');
    expect(await screen.findByText('Đã mở khóa tài khoản.')).toBeTruthy();
    expect(api.user).toHaveBeenCalledTimes(1);
  });

  it('khóa lỗi: giữ lý do để thử lại', async () => {
    const api = fake();
    api.lockUser.mockRejectedValueOnce(new Error('x'));
    view(api);
    await open();
    await click('Khóa tài khoản');
    fireEvent.change(screen.getByLabelText(/^Lý do khóa/), { target: { value: 'spam nhiều' } });
    await click('Tiếp tục');
    await click('Khóa tài khoản này');
    await screen.findByRole('alert');
    expect(screen.getByText('Lý do: spam nhiều')).toBeTruthy();
  });

  it('Hỗ trợ chỉ xem: không có nút khóa', async () => {
    view(fake(), ['support']);
    await open();
    expect(await screen.findByText('Chỉ chủ app khóa hoặc mở khóa được.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Khóa tài khoản' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tạo tài khoản người học' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa tài khoản người học' })).toBeNull();
  });

  it('đổi ngôn ngữ không gọi lại API (mỗi lần xem chi tiết ghi một dòng nhật ký)', async () => {
    const api = view();
    await open();
    await screen.findByRole('heading', { name: 'Mai' });
    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    await screen.findByText('Account details');
    expect(api.user).toHaveBeenCalledTimes(1);
    expect(api.users).toHaveBeenCalledTimes(1);
  });

  it('gỡ khóa chat: chỉ owner thấy khi đang bị hạn chế, có xác nhận và tải lại chi tiết', async () => {
    const api = fake();
    api.user
      .mockResolvedValueOnce({ ...detail, chatRestricted: true })
      .mockResolvedValueOnce({ ...detail, chatRestricted: false });
    view(api, ['owner']);
    await open();
    await click('Gỡ khóa chat');
    expect(api.chatLift).not.toHaveBeenCalled();
    await click('Xác nhận gỡ khóa');
    expect(await screen.findByText('Đã gỡ khóa chat.')).toBeTruthy();
    expect(api.chatLift).toHaveBeenCalledWith(ID);
    expect(api.user).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Gỡ khóa chat' })).toBeNull();
  });

  it('Hỗ trợ không thấy nút gỡ khóa chat dù tài khoản đang bị hạn chế', async () => {
    const api = fake();
    api.user.mockResolvedValueOnce({ ...detail, chatRestricted: true });
    view(api, ['support']);
    await open();
    expect(await screen.findByText('Đang bị hạn chế')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gỡ khóa chat' })).toBeNull();
  });

  it('lọc đang bị khóa chat, hiện nhãn trên dòng và hiện hạn khóa + lý do trong chi tiết', async () => {
    const api = fake();
    const until = '2026-12-30T10:00:00.000Z';
    api.users.mockResolvedValue({ items: [{ ...item, chatRestricted: true }], nextCursor: null });
    api.user.mockResolvedValueOnce({
      ...detail,
      chatRestricted: true,
      chatRestriction: { until, reason: 'Quấy rối trong nhóm', createdAt: '2026-12-25T10:00:00.000Z' }
    });
    view(api, ['owner']);
    await screen.findByText('Mai');
    expect(screen.getByText('Đang bị khóa chat', { selector: 'span' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Khóa chat'), { target: { value: 'true' } });
    await waitFor(() => expect(api.users).toHaveBeenLastCalledWith(expect.objectContaining({ chatRestricted: 'true' })));
    await open();
    expect(await screen.findByText('Quấy rối trong nhóm')).toBeTruthy();
    expect(screen.getByText(new Date(until).toLocaleString())).toBeTruthy();
  });

  it('hiển thị Vĩnh viễn khi khóa chat không có ngày hết hạn', async () => {
    const api = fake();
    api.user.mockResolvedValueOnce({
      ...detail,
      chatRestricted: true,
      chatRestriction: { until: null, reason: 'Spam lặp lại', createdAt: '2026-12-25T10:00:00.000Z' }
    });
    view(api, ['support']);
    await open();
    expect(await screen.findByText('Vĩnh viễn')).toBeTruthy();
    expect(screen.getByText('Spam lặp lại')).toBeTruthy();
  });

  const full = {
    ...detail, hasAvatar: true, profileNotices: [] as unknown[],
    apps: [
      { channel: 'rn', build: 2000001, lastUsedAt: '2026-12-28T01:00:00.000Z' },
      { channel: 'web', build: 7, lastUsedAt: '2026-12-27T01:00:00.000Z' },
      { channel: 'unknown', build: null, lastUsedAt: '2026-12-26T01:00:00.000Z' }
    ]
  };

  it('hiện app và phiên bản đang dùng; máy chủ cũ không gửi thì không hiện dòng nào', async () => {
    const api = fake();
    api.user.mockResolvedValueOnce(full as never);
    view(api);
    await open();
    const apps = (await screen.findByText('App đang dùng')).nextElementSibling!.textContent!;
    expect(apps).toContain('App React Native, 2.0.1');
    expect(apps).toContain('build 7');
    expect(apps).toContain('Chưa rõ (lần cuối');
    cleanup();
    view();
    await open();
    await screen.findByText('Mã người dùng');
    expect(screen.queryByText('App đang dùng')).toBeNull();
    expect(screen.queryByText('Ảnh đại diện')).toBeNull();
    for (const name of ['Nhắc đổi ảnh', 'Nhắc đổi tên']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('ảnh đại diện: chỉ xin địa chỉ khi bấm Xem; gỡ phải xác nhận', async () => {
    const api = fake();
    api.user.mockResolvedValueOnce(full as never);
    api.removeUserAvatar.mockResolvedValueOnce({ ...full, hasAvatar: false });
    view(api);
    await open();
    await screen.findByRole('button', { name: 'Xem ảnh' });
    expect(api.userAvatarUrl).not.toHaveBeenCalled();
    await click('Xem ảnh');
    expect((await screen.findByRole('img', { name: 'Ảnh đại diện của Mai' })).getAttribute('src')).toContain('/admin/v1/blob');
    await click('Nhắc đổi ảnh');
    await click('Gỡ ảnh đại diện');
    expect(api.removeUserAvatar).not.toHaveBeenCalled();
    expect(screen.getByText('Người học được báo lý do: Phản cảm, xúc phạm.')).toBeTruthy();
    await click('Gỡ ảnh');
    expect(await screen.findByText('Đã gỡ ảnh đại diện.')).toBeTruthy();
    expect(api.removeUserAvatar).toHaveBeenCalledWith(ID, 'offensive');
    expect(screen.queryByRole('button', { name: 'Nhắc đổi ảnh' })).toBeNull();
  });

  it('đặt lại tên: xác nhận rồi cập nhật cả danh sách; lỗi thì giữ bước xác nhận', async () => {
    const api = fake();
    api.user.mockResolvedValueOnce(full as never);
    api.resetUserName.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ ...detail, displayName: 'Người học' });
    view(api);
    await open();
    await click('Nhắc đổi tên');
    await click('Đặt lại tên hiển thị');
    await click('Đặt lại tên');
    await screen.findByRole('alert');
    await click('Đặt lại tên');
    expect(await screen.findByText('Đã đặt lại tên hiển thị.')).toBeTruthy();
    expect(screen.queryByText('Mai')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nhắc đổi tên' })).toBeNull();
  });

  it('Hỗ trợ biết có ảnh nhưng không xem, không gỡ, không đặt lại tên được', async () => {
    const api = fake();
    api.user.mockResolvedValueOnce(full as never);
    view(api, ['support']);
    await open();
    expect((await screen.findByText('Ảnh đại diện')).nextElementSibling!.textContent).toBe('Có');
    for (const name of ['Xem ảnh', 'Nhắc đổi ảnh', 'Nhắc đổi tên']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('nhắc đổi tên: chọn lý do rồi gửi, hiện trạng thái người học đã xem hay đã đổi', async () => {
    const api = fake();
    const at = '2026-12-29T01:00:00.000Z';
    api.user.mockResolvedValueOnce({ ...full, profileNotices: [{ target: 'avatar', kind: 'change', reason: 'other', createdAt: at, seenAt: at, doneAt: at }] } as never);
    api.sendProfileNotice.mockResolvedValueOnce({ ...full, profileNotices: [{ target: 'name', kind: 'change', reason: 'impersonation', createdAt: at, seenAt: null, doneAt: null }] });
    view(api);
    await open();
    expect((await screen.findByText('Lời nhắc về ảnh')).nextElementSibling!.textContent).toContain('Người học đã đổi.');
    await click('Nhắc đổi tên');
    fireEvent.change(screen.getByLabelText('Lý do, người học sẽ thấy'), { target: { value: 'impersonation' } });
    await click('Gửi lời nhắc');
    expect(await screen.findByText('Đã gửi lời nhắc.')).toBeTruthy();
    expect(api.sendProfileNotice).toHaveBeenCalledWith(ID, 'name', 'impersonation');
    expect((await screen.findByText('Lời nhắc về tên')).nextElementSibling!.textContent).toContain('Mạo danh người khác. Người học chưa xem.');
  });
});
