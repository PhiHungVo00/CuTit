// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import type { CheckResult } from './scheduler';

const checkNow = vi.hoisted(() => vi.fn<() => Promise<CheckResult>>());
vi.mock('./start', () => ({ engine: { checkNow } }));

import UpdateCheckRow from './UpdateCheckRow';

beforeEach(() => {
  vi.stubEnv('VITE_APP_VERSION', '2.3.4');
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  checkNow.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('UpdateCheckRow', () => {
  it('là nút type=button mang lớp hàng sẵn có, dòng phụ mặc định có phiên bản', () => {
    render(<UpdateCheckRow />);
    const button = screen.getByRole('button', { name: /Kiểm tra cập nhật/ });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toBe('checkpref link-row');
    expect(button.querySelector('svg use')?.getAttribute('href')).toBe('#cu-update');
    expect(screen.getByRole('status').textContent).toBe('Phiên bản 2.3.4');
  });

  it('đang kiểm thì khóa nút, aria-busy, và dòng phụ báo đang kiểm', async () => {
    let finish!: (r: CheckResult) => void;
    checkNow.mockReturnValue(new Promise<CheckResult>((resolve) => (finish = resolve)));
    render(<UpdateCheckRow />);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra cập nhật/ }));
    const button = screen.getByRole('button', { name: /Kiểm tra cập nhật/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('Đang kiểm tra…');
    finish({ kind: 'latest' });
    expect(await screen.findByText('Bạn đang dùng bản mới nhất')).toBeTruthy();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBe('false');
  });

  it('kết quả mới nhất', async () => {
    checkNow.mockResolvedValue({ kind: 'latest' });
    render(<UpdateCheckRow />);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra cập nhật/ }));
    expect(await screen.findByText('Bạn đang dùng bản mới nhất')).toBeTruthy();
  });

  it('kết quả có bản mới: kèm phiên bản hoặc chỉ báo có bản mới', async () => {
    checkNow.mockResolvedValueOnce({ kind: 'available', version: '3.0.0' });
    render(<UpdateCheckRow />);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra cập nhật/ }));
    expect(await screen.findByText('Có bản mới 3.0.0')).toBeTruthy();

    checkNow.mockResolvedValueOnce({ kind: 'available', version: null });
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra cập nhật/ }));
    expect(await screen.findByText('Có bản mới')).toBeTruthy();
  });

  it('kết quả lỗi', async () => {
    checkNow.mockResolvedValue({ kind: 'failed' });
    render(<UpdateCheckRow />);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra cập nhật/ }));
    expect(await screen.findByText('Không kiểm tra được, hãy thử lại khi có mạng')).toBeTruthy();
  });

  it('bản tiếng Anh', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    checkNow.mockResolvedValue({ kind: 'available', version: '3.0.0' });
    render(<UpdateCheckRow />);
    expect(screen.getByRole('status').textContent).toBe('Version 2.3.4');
    fireEvent.click(screen.getByRole('button', { name: /Check for updates/ }));
    expect(await screen.findByText('New version 3.0.0 available')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Check for updates/ }).textContent).toContain('Check for updates');
  });
});
