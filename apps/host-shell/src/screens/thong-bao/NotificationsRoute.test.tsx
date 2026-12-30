// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import NotificationCount from './NotificationCount';
import NotificationsRoute from './NotificationsRoute';

const api = vi.hoisted(() => ({
  request: vi.fn(),
  feedback: vi.fn(),
  profile: vi.fn(),
  info: vi.fn(),
  change: vi.fn()
}));
vi.mock('@vietlearning/api-client', () => ({ request: api.request }));
vi.mock('@vietlearning/api-client/feedback', () => ({ listMyFeedback: api.feedback }));
vi.mock('@vietlearning/api-client/profileNotices', () => ({ listProfileNotices: api.profile }));
vi.mock('@vietlearning/api-client/session', () => ({
  AUTH_STORAGE_KEY: 'becutit.auth',
  getAuthSession: () => ({ info: api.info, onUserChange: api.change, blockedReason: () => null })
}));

const at = '2026-12-30T00:00:00.000Z';
const announcement = {
  id: 'news', titleVi: 'Tin mới', bodyVi: 'Nội dung', titleEn: 'News', bodyEn: 'Details',
  targetPath: '/luyen-tap-chung', sentAt: at
};
const show = () => render(<MemoryRouter><NotificationsRoute /></MemoryRouter>);

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  api.info.mockResolvedValue({ userId: 'u1' });
  api.change.mockReturnValue(() => undefined);
  api.profile.mockResolvedValue([]);
  api.feedback.mockResolvedValue({ items: [] });
  api.request.mockImplementation(async (path: string) => path === '/v1/announcements' ? { items: [] } : { requests: [] });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('giữ ba nguồn còn lại khi Gateway cũ trả 404 cho lời nhắc hồ sơ', async () => {
  api.profile.mockRejectedValue({ status: 404 });
  api.request.mockImplementation(async (path: string) => path === '/v1/announcements'
    ? { items: [announcement] } : { requests: [{ id: 'r', from: { displayName: 'Lan' }, createdAt: at }] });
  api.feedback.mockResolvedValue({ items: [
    { id: 'f', unread: false, events: [{ at, message: 'Đã nhận và xử lý.' }] },
    { id: 'status-only', unread: true, events: [{ at, message: null }] }
  ] });
  show();
  expect(screen.getByRole('status').textContent).toContain('Đang tải thông báo');
  expect((await screen.findByRole('link', { name: /Lan gửi lời mời/ })).getAttribute('href')).toBe('/ban-be');
  expect(screen.getByRole('link', { name: /Tin mới/ }).getAttribute('href')).toBe('/luyen-tap-chung');
  const feedback = screen.getByRole('link', { name: /Góp ý của bạn đã được trả lời/ });
  expect(feedback.getAttribute('href')).toBe('/gop-y/cua-toi?muc=f');
  expect(within(feedback).queryByText('Chưa đọc')).toBeNull();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
});

it('hiện bản tin tiếng Anh và chỉ lưu trạng thái đã đọc cho đúng tài khoản', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  api.request.mockImplementation(async (path: string) => path === '/v1/announcements'
    ? { items: [announcement] } : { requests: [] });
  api.profile.mockResolvedValue([{ id: 'p', target: 'avatar', createdAt: at }]);
  const view = show();
  const link = await screen.findByRole('link', { name: /News.*Details.*Unread/ });
  expect(screen.getByRole('link', { name: /profile picture/ }).getAttribute('href')).toBe('/ho-so');
  fireEvent.click(link);
  view.unmount();
  const count = render(<MemoryRouter><NotificationCount /></MemoryRouter>);
  expect(await screen.findByText('1 unread')).toBeTruthy();
  count.unmount();
  api.info.mockResolvedValue({ userId: 'u2' });
  render(<MemoryRouter><NotificationCount /></MemoryRouter>);
  expect(await screen.findByText('2 unread')).toBeTruthy();
});

it('có trạng thái rỗng và tải lại khi nối mạng', async () => {
  const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
  show();
  expect(screen.getByRole('status').textContent).toBe('Kết nối mạng để xem thông báo.');
  expect(api.request).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expect(await screen.findByText('Bạn chưa có thông báo nào.')).toBeTruthy();
});
