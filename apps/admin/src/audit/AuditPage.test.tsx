import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { AuditEntrySchema, type AuditEntry } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { AuditPage } from './AuditPage.js';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const legacyEntry = (id: number, action: AuditEntry['action'] = 'user.lock'): AuditEntry => ({
  id,
  at: '2026-12-20T08:00:00.000Z',
  actorKind: 'user',
  actorUserIdShort: 'abcd1234',
  action,
  targetType: 'user',
  targetId: '11112222',
  meta: {}
});

const entry = (
  id: number,
  action: AuditEntry['action'] = 'user.lock',
  overrides: Partial<AuditEntry> = {}
): AuditEntry => ({
  ...legacyEntry(id, action),
  actorUsername: 'minh_owner',
  targetName: 'hoc_vien_1',
  ...overrides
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

  it('hiển thị tên người làm và tên đối tượng, thiếu thì giữ như cũ', async () => {
    setup([
      entry(1, 'user.lock', { actorUsername: 'minh_owner', targetName: 'hoc_vien_1' }),
      entry(2, 'user.unlock', { actorUsername: null, targetName: null }),
      entry(3, 'account.create', {
        actorKind: 'cli',
        actorUserIdShort: null,
        actorUsername: null,
        targetType: 'admin_account',
        targetName: 'bien_tap_1'
      }),
      entry(4, 'content.update', {
        actorUsername: 'editor_1',
        targetType: 'unknown_type',
        targetName: 'Mục đặc biệt'
      })
    ]);

    const rows = await screen.findAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows[0]!.textContent).toContain('Người làm minh_owner');
    expect(rows[0]!.textContent).toContain('Tài khoản: hoc_vien_1');

    expect(rows[1]!.textContent).toContain('Người làm quản trị viên');
    expect(rows[1]!.textContent).toContain('Tài khoản');
    expect(rows[1]!.textContent).not.toContain('Tài khoản:');

    expect(rows[2]!.textContent).toContain('Người làm dòng lệnh (hệ thống)');
    expect(rows[2]!.textContent).toContain('Tài khoản quản trị: bien_tap_1');

    expect(rows[3]!.textContent).toContain('Người làm editor_1');
    expect(rows[3]!.textContent).toContain('Mục đặc biệt');
  });

  it('lọc theo người chờ gõ xong mới gọi API và xóa bộ lọc gọi lại ngay', async () => {
    vi.useFakeTimers();
    const { audit } = setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const input = screen.getByLabelText('Người làm');
    expect(audit).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: 'm' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(audit).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: '  minh_owner  ' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(349);
    });
    expect(audit).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(audit).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenLastCalledWith({
      action: undefined, actor: 'minh_owner', from: undefined, to: undefined, cursor: undefined
    });

    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect((input as HTMLInputElement).value).toBe('');
    expect(audit).toHaveBeenCalledTimes(3);
    expect(audit).toHaveBeenLastCalledWith({
      action: undefined, from: undefined, to: undefined, cursor: undefined
    });
  });

  it('nhấn Enter ở ô lọc theo người gọi API ngay', async () => {
    const { audit } = setup();
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });

    const input = screen.getByLabelText('Người làm');
    fireEvent.change(input, { target: { value: '  lan_admin  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(audit).toHaveBeenLastCalledWith({
      action: undefined, actor: 'lan_admin', from: undefined, to: undefined, cursor: undefined
    }));
  });

  it('Gateway cũ không trả actorUsername thì ẩn ô lọc theo người và hiển thị như cũ', async () => {
    const { audit } = setup([legacyEntry(1)]);
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });

    expect(screen.queryByLabelText('Người làm')).toBeNull();
    expect(screen.getByText(/quản trị viên/)).toBeTruthy();
    expect(screen.getByText('Tài khoản')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Loại thao tác'), { target: { value: 'user.unlock' } });
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith({
      action: 'user.unlock', from: undefined, to: undefined, cursor: undefined
    }));
  });

  it('Gateway mới chỉ trả dòng CLI (actorUsername null) vẫn hiện ô lọc theo người', async () => {
    setup([entry(1, 'account.create', { actorKind: 'cli', actorUserIdShort: null, actorUsername: null, targetName: null })]);
    await screen.findByText('Tạo tài khoản quản trị', { selector: 'h3' });
    expect(screen.getByLabelText('Người làm')).toBeTruthy();
  });

  it('màn trống nói rõ bước tiếp theo khi không lọc và khi có lọc', async () => {
    const emptyAudit = vi.fn(async () => ({ items: [] as AuditEntry[], nextCursor: null as string | null }));
    const { unmount } = render(
      <I18nProvider initial="vi">
        <AuditPage client={{ audit: emptyAudit } as unknown as AdminClient} />
      </I18nProvider>
    );
    const noFilterTitle = await screen.findByText('Chưa có dòng nhật ký nào.');
    const noFilterStatus = noFilterTitle.closest('[role="status"]');
    expect(noFilterStatus?.textContent).toContain('tự động hiện ở đây');
    unmount();

    const filterAudit = vi.fn()
      .mockResolvedValueOnce({ items: [entry(1)], nextCursor: null })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    render(
      <I18nProvider initial="vi">
        <AuditPage client={{ audit: filterAudit } as unknown as AdminClient} />
      </I18nProvider>
    );
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });
    fireEvent.change(screen.getByLabelText('Người làm'), { target: { value: 'khong_co' } });
    fireEvent.keyDown(screen.getByLabelText('Người làm'), { key: 'Enter' });

    const filteredTitle = await screen.findByText('Không có dòng nhật ký khớp bộ lọc.');
    const filteredStatus = filteredTitle.closest('[role="status"]');
    expect(filteredStatus?.textContent).toContain('Xóa bộ lọc');
    expect(screen.getByLabelText('Người làm')).toBeTruthy();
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

  it('hiện nguyên mã action lạ từ Gateway mới hơn và tên người làm đã xóa', async () => {
    const unknownEntry = AuditEntrySchema.parse(entry(99, 'future.rollback_action', {
      actorUsername: 'cu_nhan_vien',
      targetName: null
    }));
    setup([unknownEntry]);
    await screen.findByText('future.rollback_action', { selector: 'h3' });
    expect(screen.getByText(/cu_nhan_vien/)).toBeTruthy();
  });

  it('đổi ngôn ngữ không gọi lại API', async () => {
    const { audit } = setup();
    await screen.findByText('Khóa tài khoản người học', { selector: 'h3' });
    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    expect(await screen.findByText('Admin audit log')).toBeTruthy();
    expect(screen.getByLabelText('Actor')).toBeTruthy();
    expect(audit).toHaveBeenCalledTimes(1);
  });
});
