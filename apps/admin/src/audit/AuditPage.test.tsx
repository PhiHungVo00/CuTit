import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AuditEntry } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { AuditPage } from './AuditPage.js';

afterEach(cleanup);

const entry = (id: number, action: AuditEntry['action'] = 'user.lock'): AuditEntry => ({
  id,
  at: '2026-12-20T08:00:00.000Z',
  actorKind: 'user',
  actorUserIdShort: 'abcd1234',
  action,
  targetType: 'user',
  targetId: '11112222',
  meta: {}
});

function Toggle() {
  const { toggle } = useI18n();
  return <button type="button" onClick={toggle}>đổi</button>;
}

function setup(items: AuditEntry[] = [entry(1)]) {
  const audit = vi.fn(async () => ({ items, nextCursor: null as string | null }));
  render(
    <I18nProvider initial="vi">
      <Toggle />
      <AuditPage client={{ audit } as unknown as AdminClient} />
    </I18nProvider>
  );
  return { audit };
}

describe('AuditPage', () => {
  it('lọc theo loại thao tác và khoảng ngày, xóa bộ lọc gọi lại rỗng', async () => {
    const { audit } = setup();
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });

    fireEvent.change(screen.getByLabelText('Loại thao tác'), { target: { value: 'user.unlock' } });
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith({
      action: 'user.unlock', from: undefined, to: undefined, cursor: undefined
    }));

    fireEvent.change(screen.getByLabelText('Từ ngày (UTC)'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Đến ngày (UTC)'), { target: { value: '2026-12-10' } });
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith({
      action: 'user.unlock', from: '2026-12-01', to: '2026-12-10', cursor: undefined
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith({
      action: undefined, from: undefined, to: undefined, cursor: undefined
    }));
  });

  it('báo lỗi và không gọi API khi ngày bắt đầu sau ngày kết thúc', async () => {
    const { audit } = setup();
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });
    const before = audit.mock.calls.length;

    fireEvent.change(screen.getByLabelText('Từ ngày (UTC)'), { target: { value: '2026-12-10' } });
    await waitFor(() => expect(audit.mock.calls.length).toBe(before + 1));

    const afterFrom = audit.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Đến ngày (UTC)'), { target: { value: '2026-12-05' } });
    expect((await screen.findByRole('alert')).textContent).toContain('trước hoặc bằng');
    expect(audit.mock.calls.length).toBe(afterFrom);
  });

  it('tải thêm lỗi giữ danh sách cũ và thử lại đúng cursor', async () => {
    const audit = vi.fn()
      .mockResolvedValueOnce({ items: [entry(2)], nextCursor: '2' })
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ items: [entry(1, 'auth.login')], nextCursor: null });

    render(
      <I18nProvider initial="vi">
        <AuditPage client={{ audit } as unknown as AdminClient} />
      </I18nProvider>
    );
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }));
    await screen.findByRole('alert');
    expect(screen.getByText('Khóa tài khoản người học', { selector: 'h3' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Phiên đăng nhập mới')).toBeTruthy();
    expect(audit).toHaveBeenLastCalledWith({ action: undefined, from: undefined, to: undefined, cursor: '2' });
  });

  it('đổi ngôn ngữ không gọi lại API', async () => {
    const { audit } = setup();
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });
    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    expect(await screen.findByText('Admin audit log')).toBeTruthy();
    expect(audit).toHaveBeenCalledTimes(1);
  });
});
