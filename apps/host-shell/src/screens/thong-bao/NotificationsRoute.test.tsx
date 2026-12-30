// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearInboxCache } from './useInbox';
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
  clearInboxCache();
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
  expect((await screen.findByRole('link', { name: /Lan gửi lời mời.*Xem lời mời/ })).getAttribute('href')).toBe('/ban-be');
  expect(screen.getByRole('link', { name: /Tin mới.*Mở ngay/ }).getAttribute('href')).toBe('/luyen-tap-chung');
  const feedback = screen.getByRole('link', { name: /Góp ý của bạn đã được trả lời.*Xem trả lời/ });
  expect(feedback.getAttribute('href')).toBe('/gop-y/cua-toi?muc=f');
  expect(within(feedback).queryByText('Chưa đọc')).toBeNull();
  expect(screen.getByRole('heading', { name: /Mới/ })).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Đã xem/ })).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  // Bộ lọc chip theo loại hoạt động đúng
  fireEvent.click(screen.getByRole('button', { name: /Kết bạn/ }));
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.queryByRole('heading', { name: /Đã xem/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Tất cả/ }));
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
});

it('hiện bản tin tiếng Anh, đánh dấu đã xem và chỉ lưu trạng thái đã đọc cho đúng tài khoản', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  api.request.mockImplementation(async (path: string) => path === '/v1/announcements'
    ? { items: [announcement] } : { requests: [] });
  api.profile.mockResolvedValue([{ id: 'p', target: 'avatar', createdAt: at }]);
  const view = show();
  const link = await screen.findByRole('link', { name: /News.*Details.*Open now/ });
  expect(screen.getByRole('link', { name: /profile picture.*Change photo/ }).getAttribute('href')).toBe('/ho-so');
  expect(within(link).getByText('Unread')).toBeTruthy();
  fireEvent.click(link);
  view.unmount();
  const count = render(<MemoryRouter><NotificationCount /></MemoryRouter>);
  expect(await screen.findByText('1 unread')).toBeTruthy();
  count.unmount();
  api.info.mockResolvedValue({ userId: 'u2' });
  render(<MemoryRouter><NotificationCount /></MemoryRouter>);
  expect(await screen.findByText('2 unread')).toBeTruthy();
});

it('nút đánh dấu đã xem bỏ qua góp ý do máy chủ quản lý', async () => {
  api.request.mockImplementation(async (path: string) => path === '/v1/announcements'
    ? { items: [announcement] } : { requests: [] });
  api.feedback.mockResolvedValue({ items: [
    { id: 'f', unread: true, events: [{ at, message: 'Cảm ơn bạn.' }] }
  ] });
  show();
  const markAll = await screen.findByRole('button', { name: 'Đánh dấu đã xem' });
  fireEvent.click(markAll);
  expect(await screen.findByRole('heading', { name: /Đã xem/ })).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Mới/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đánh dấu đã xem' })).toBeNull();
});

it('có trạng thái rỗng vui có nút hành động và tải lại khi nối mạng', async () => {
  const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
  show();
  expect(screen.getByRole('status').textContent).toBe('Kết nối mạng để xem thông báo.');
  expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
  expect(api.request).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expect(await screen.findByText('Bạn chưa có thông báo nào.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Học bài ngay' }).getAttribute('href')).toBe('/');
});
