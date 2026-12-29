import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { DownloadData } from './DownloadData';
import { LockedAccount } from './LockedAccount';
import { makeDeps, renderAt } from './testkit';

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

const download = () => fireEvent.click(screen.getByRole('button', { name: 'Tải dữ liệu của tôi' }));

describe('DownloadData', () => {
  it('gửi nốt dữ liệu chưa đồng bộ rồi lưu đúng tệp máy chủ gửi', async () => {
    const f = makeDeps({ kind: 'account' });
    const save = vi.fn();
    renderAt(<DownloadData deps={f.deps} native={false} save={save} />);
    download();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(f.calls).toEqual(['flush', 'export']);
    expect(save.mock.calls[0]![0]).toMatch(/^becutit-du-lieu-\d{4}-\d{2}-\d{2}\.json$/);
    expect(save.mock.calls[0]![1]).toBe('{"format":"becutit-account-export"}');
    expect(await screen.findByText(/Đã tải tệp/)).toBeTruthy();
  });

  it('gửi nốt lỗi (tài khoản bị khóa) vẫn tải được', async () => {
    const f = makeDeps({ kind: 'account' });
    f.engine.flush.mockRejectedValue(new Error('403'));
    const save = vi.fn();
    renderAt(<DownloadData deps={f.deps} native={false} save={save} />);
    download();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['quota', 'một giờ'],
    ['offline', 'mạng'],
    ['server', 'Chưa tải được']
  ])('lỗi %s => báo rõ, không lưu tệp', async (kind, text) => {
    const f = makeDeps({ kind: 'account' });
    f.session.exportData.mockRejectedValue(Object.assign(new Error('x'), { kind }));
    const save = vi.fn();
    renderAt(<DownloadData deps={f.deps} native={false} save={save} />);
    download();
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(save).not.toHaveBeenCalled();
  });

  it('bản Android: chỉ hướng dẫn mở bản web, không có nút', () => {
    renderAt(<DownloadData deps={makeDeps().deps} native />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/app\.becutit\.me/)).toBeTruthy();
  });
});

describe('LockedAccount', () => {
  const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
  const open = (f = makeDeps({ kind: 'account' })) => {
    renderAt(<LockedAccount deps={f.deps} />, '/tai-khoan-bi-khoa');
    return f;
  };

  it('đăng xuất khi bị khóa đi đường giữ tiến độ, không xóa gì', async () => {
    const f = open();
    await click('Đăng xuất, giữ tiến độ trên máy');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(f.calls).toEqual(['logout', 'signOutKeepLocal']);
    expect(f.engine.signOut).not.toHaveBeenCalled();
    expect(f.engine.resetLocal).not.toHaveBeenCalled();
  });

  it('đăng xuất lỗi mạng: báo và ở lại màn này', async () => {
    const f = makeDeps({ kind: 'account' });
    f.session.logout.mockRejectedValue(Object.assign(new Error('x'), { kind: 'offline' }));
    open(f);
    await click('Đăng xuất, giữ tiến độ trên máy');
    expect((await screen.findByRole('alert')).textContent).toContain('mạng');
    expect(screen.getByTestId('where').textContent).toBe('/tai-khoan-bi-khoa');
  });

  it('xóa ngay đòi gõ đúng từ xác nhận; xóa sau 30 ngày chỉ có với tài khoản thật', async () => {
    const f = open();
    await click('Xóa tài khoản');
    expect(await screen.findByRole('button', { name: 'Xóa sau 30 ngày' })).toBeTruthy();
    const now = screen.getByRole('button', { name: 'Xóa ngay' }) as HTMLButtonElement;
    expect(now.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Gõ XÓA để xóa ngay'), { target: { value: 'xóa' } });
    expect(now.disabled).toBe(false);
    fireEvent.click(now);
    await waitFor(() => expect(f.calls).toEqual(['delete:now', 'resetLocal']));
  });

  it('kiểm tra lại: còn khóa thì báo, mở rồi thì có đường về học', async () => {
    const f = makeDeps({ kind: 'account' });
    f.engine.flush.mockResolvedValueOnce(false);
    open(f);
    await click('Kiểm tra lại');
    expect(await screen.findByText('Tài khoản vẫn đang bị khóa.')).toBeTruthy();
    await click('Kiểm tra lại');
    expect(await screen.findByText('Tài khoản đã mở lại.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Về học' })).toBeTruthy();
  });

  it('khách: không có lựa chọn xóa sau 30 ngày, vẫn tải được dữ liệu', async () => {
    open(makeDeps({ kind: 'guest' }));
    expect(await screen.findByRole('button', { name: 'Tải dữ liệu của tôi' })).toBeTruthy();
    await click('Xóa tài khoản');
    expect(screen.queryByRole('button', { name: /sau 30 ngày/ })).toBeNull();
  });
});
