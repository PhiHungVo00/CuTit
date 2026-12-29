import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { UsersPage } from './UsersPage.js';

afterEach(cleanup);
const ID = '11111111-1111-4111-8111-111111111111';
const item = { id: ID, kind: 'account', status: 'active', username: 'mai.le', handle: null, displayName: 'Mai', createdAt: '2026-11-26T01:00:00.000Z', lastActiveAt: null, chatRestricted: false };
const detail = { ...item, deleteAt: null, lock: null, identities: [], level: 1, activeSessions: 0, xp: 10, lessonsCompleted: 0, activeDays: 1, friends: 0, feedbackCount: 0, reportsAgainst: 0, chatRestriction: null as null | { until: string | null; reason: string; createdAt: string } };
const locked = { ...detail, status: 'locked', lock: { at: '2026-12-25T01:00:00.000Z', reason: 'quấy rối' } };

function fake() {
  return {
    users: vi.fn(async () => ({ items: [item], nextCursor: null as string | null })),
    user: vi.fn(async () => detail),
    lockUser: vi.fn(async () => locked),
    unlockUser: vi.fn(async () => detail),
    chatLift: vi.fn(async () => ({ lifted: 1 }))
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
});
