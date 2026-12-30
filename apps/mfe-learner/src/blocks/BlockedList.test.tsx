import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import BlockedList from './BlockedList';

const h = vi.hoisted(() => ({ request: vi.fn(), info: vi.fn(), session: { current: null as unknown } }));
vi.mock('@vietlearning/api-client/session', () => ({ getAuthSession: () => ({ info: h.info }) }));
vi.mock('@vietlearning/api-client', () => ({ request: h.request }));
vi.mock('../events/useEventSession', () => ({ useEventSession: () => h.session.current }));

const SESSION = { signal: new AbortController().signal, getToken: async () => 't' };
const PEOPLE = [
  { userId: '11111111-1111-4111-8111-111111111111', displayName: 'Lan', blockedAt: '2026-12-30T01:00:00.000Z' },
  { userId: '22222222-2222-4222-8222-222222222222', displayName: null, blockedAt: '2026-12-29T01:00:00.000Z' }
];
const show = () => render(<MemoryRouter><BlockedList /></MemoryRouter>);

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  h.session.current = SESSION;
  h.info.mockResolvedValue({ kind: 'account' });
});
afterEach(() => {
  cleanup();
  h.request.mockReset();
  learnerStore.getState().reset();
});

describe('Người đã chặn', () => {
  it('hiện danh sách; bỏ chặn gọi DELETE rồi mới gỡ dòng', async () => {
    h.request.mockResolvedValueOnce({ blocked: PEOPLE }).mockResolvedValueOnce({ blocked: false });
    show();
    expect(await screen.findByText('Lan')).toBeTruthy();
    expect(screen.getByText('Người dùng')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ chặn Lan' }));
    expect(await screen.findByText('Đã bỏ chặn Lan.')).toBeTruthy();
    expect(screen.queryByText('Lan')).toBeNull();
    expect(h.request.mock.calls[1]![0]).toBe(`/v1/chat/blocks/${PEOPLE[0]!.userId}`);
    expect(h.request.mock.calls[1]![1]).toMatchObject({ method: 'DELETE' });
  });

  it('bỏ chặn lỗi thì dòng còn nguyên và báo lỗi', async () => {
    h.request.mockResolvedValueOnce({ blocked: PEOPLE }).mockRejectedValueOnce(new Error('x'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ chặn Lan' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Lan')).toBeTruthy();
  });

  it('tải lỗi thì có nút tải lại; danh sách trống có lời nhắn', async () => {
    h.request.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ blocked: [] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Tải lại' }));
    expect(await screen.findByText('Bạn chưa chặn ai.')).toBeTruthy();
  });

  it('đang mở phiên thì hiện "Đang tải", không báo nhầm là cần tài khoản', async () => {
    h.session.current = null;
    show();
    await act(async () => {});
    expect(screen.getByText('Đang tải…')).toBeTruthy();
  });

  it('không có tài khoản thì không gọi máy chủ', async () => {
    h.session.current = null;
    h.info.mockResolvedValue(null);
    show();
    expect(await screen.findByText('Cần tài khoản đang kết nối để xem danh sách này.')).toBeTruthy();
    expect(h.request).not.toHaveBeenCalled();
  });
});
