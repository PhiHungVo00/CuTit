import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { ProfileScreen } from './ProfileScreen';

const auth = vi.hoisted(() => ({
  info: vi.fn(),
  onUserChange: vi.fn(),
  readIdentity: vi.fn()
}));
vi.mock('@vietlearning/api-client/session', () => ({
  AUTH_STORAGE_KEY: 'becutit.auth',
  getAuthSession: () => auth
}));
vi.mock('./profileIdentity', () => ({ readIdentity: auth.readIdentity }));
vi.mock('@vietlearning/api-client/avatar', () => ({ avatarUrl: vi.fn(async () => null) }));

const notices = vi.hoisted(() => ({ items: [] as { id: string; target: string; kind: string; reason: string; createdAt: string }[], dismissed: [] as string[] }));
vi.mock('@vietlearning/api-client/profileNotices', () => ({
  listProfileNotices: async () => [...notices.items],
  dismissProfileNotice: async (id: string) => {
    notices.dismissed.push(id);
    notices.items = notices.items.filter((n) => n.id !== id);
  }
}));
const unreadFeedbackCount = vi.fn(async () => 0);
vi.mock('@vietlearning/api-client/feedback', () => ({
  unreadCounts: async () => ({ count: await unreadFeedbackCount(), profile: notices.items.length }),
  listMyFeedback: vi.fn(),
  markFeedbackRead: vi.fn(),
  submitFeedback: vi.fn()
}));

const lang = (uiLanguage: 'vi' | 'en') => learnerStore.getState().setPreferences({ uiLanguage });
const show = () =>
  render(
    <MemoryRouter>
      <ProfileScreen />
    </MemoryRouter>
  );

beforeEach(() => {
  lang('vi');
  auth.info.mockReset().mockResolvedValue(null);
  auth.onUserChange.mockReset().mockReturnValue(() => undefined);
  auth.readIdentity.mockReset();
  localStorage.clear();
  unreadFeedbackCount.mockReset();
  unreadFeedbackCount.mockResolvedValue(0);
  notices.items = [];
  notices.dismissed = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  learnerStore.getState().reset();
  progressStore.getState().resetProgress();
});

describe('ProfileScreen', () => {
  const notice = (id: string, target: string, kind: string, reason: string) => ({ id, target, kind, reason, createdAt: '2026-12-29T01:00:00.000Z' });

  it('lời nhắc về ảnh, tên: giọng nhẹ, có nút tới màn đổi, để sau được; không có thì không hiện gì', async () => {
    notices.items = [notice('a', 'avatar', 'change', 'offensive'), notice('b', 'name', 'removed', 'impersonation')];
    show();
    const box = within(await screen.findByRole('region', { name: 'Lời nhắn về hồ sơ' }));
    expect(box.getByRole('heading', { name: 'Bạn đổi ảnh đại diện khác nhé?' })).toBeTruthy();
    expect(box.getByRole('link', { name: 'Đổi ảnh' }).getAttribute('href')).toBe('/ho-so/nhan-vat');
    expect(box.getByRole('heading', { name: 'Tên hiển thị của bạn đã được đặt lại' })).toBeTruthy();
    expect(box.getByRole('link', { name: 'Đổi tên' }).getAttribute('href')).toBe('/ho-so/ten-hien-thi');
    fireEvent.click(box.getByRole('button', { name: 'Để sau' }));
    await waitFor(() => expect(notices.dismissed).toEqual(['a']));
    fireEvent.click(await screen.findByRole('button', { name: 'Đã hiểu' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Lời nhắn về hồ sơ' })).toBeNull());
    expect(notices.dismissed).toEqual(['a', 'b']);
  });

  it('khách thấy một h1, tên mặc định và các mục sửa hồ sơ', async () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['Hồ sơ']);
    expect(await screen.findByText('Đang dùng thử, chưa có tài khoản')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Bạn học tiếng Việt' })).toBeTruthy();
    const card = screen.getByRole('region', { name: 'Bạn học tiếng Việt' });
    expect(within(card).getByRole('link', { name: 'Đăng ký' }).getAttribute('href')).toBe('/dang-nhap?tab=dang-ky');
    expect(within(card).getByRole('link', { name: 'Đăng nhập' }).getAttribute('href')).toBe('/dang-nhap');
    expect(screen.queryByRole('heading', { name: 'Giữ tiến độ học' })).toBeNull();
    expect(auth.readIdentity).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Sửa hồ sơ'));
    expect(screen.getByRole('link', { name: 'Tên hiển thị' }).getAttribute('href')).toBe('/ho-so/ten-hien-thi');
    expect(screen.queryByRole('button', { name: 'Chọn ảnh' })).toBeNull();
  });

  it.each(['vi', 'en'] as const)('Cài đặt chỉ từ bánh răng, không còn Xếp lớp ở Hồ sơ (%s)', (locale) => {
    lang(locale);
    const { container } = show();
    const settings = screen.getAllByRole('link', { name: locale === 'vi' ? 'Cài đặt' : 'Settings' });
    expect(settings).toHaveLength(1);
    expect(settings[0]?.closest('header')).toBeTruthy();
    expect(settings[0]?.getAttribute('href')).toBe('/cai-dat');
    expect(container.querySelector('a[href="/cai-dat/quyen-rieng-tu"]')).toBeNull();
    expect(container.querySelectorAll('a[href="/bat-dau"]')).toHaveLength(0);
  });

  it('hiện tên và handle của tài khoản', async () => {
    auth.info.mockResolvedValue({ kind: 'account', userId: 'a' });
    auth.readIdentity.mockResolvedValue({ name: 'Lan', handle: 'lan.hoc' });
    show();
    expect(await screen.findByRole('heading', { level: 2, name: 'Lan' })).toBeTruthy();
    expect(screen.getByText('@lan.hoc')).toBeTruthy();
    expect(screen.queryByText('Đang dùng thử, chưa có tài khoản')).toBeNull();
    expect(screen.queryByRole('link', { name: /Đăng ký|Đăng nhập/ })).toBeNull();
  });

  it('lỗi mạng dùng tên mặc định và vẫn cho xem tiến độ', async () => {
    auth.info.mockResolvedValue({ kind: 'account', userId: 'a' });
    auth.readIdentity.mockRejectedValue(new Error('offline'));
    show();
    await waitFor(() => expect(auth.readIdentity).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('heading', { level: 2, name: 'Bạn học tiếng Việt' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tiến độ học' })).toBeTruthy();
  });

  it('ẩn danh tính cũ khi đổi tài khoản, kể cả khi tài khoản mới chưa tải xong', async () => {
    auth.info.mockResolvedValue({ kind: 'account', userId: 'a' });
    let complete: (value: { name: string }) => void = () => undefined;
    auth.readIdentity.mockResolvedValueOnce({ name: 'Lan', handle: 'lan.hoc' })
      .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    show();
    await screen.findByRole('heading', { name: 'Lan' });
    auth.info.mockResolvedValue({ kind: 'account', userId: 'b' });
    await act(async () => {
      for (const [listener] of auth.onUserChange.mock.calls) listener();
    });
    expect(screen.queryByRole('heading', { name: 'Lan' })).toBeNull();
    expect(screen.queryByText('@lan.hoc')).toBeNull();
    await waitFor(() => expect(auth.readIdentity).toHaveBeenCalledTimes(2));
    await act(async () => { complete({ name: 'Minh' }); });
    expect(await screen.findByRole('heading', { name: 'Minh' })).toBeTruthy();
  });

  it('dùng “1 day” trong ô số liệu trong tiếng Anh', () => {
    lang('en');
    learnerStore.setState({ activity: { [dayKey(new Date())]: 600 } });
    progressStore.setState({ xpByDay: { [dayKey(new Date())]: 10 } });
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Learning progress' }).getAttribute('href')).toBe('/tien-do');
    expect(within(screen.getByRole('list', { name: 'Your numbers' })).getByText('1 day')).toBeTruthy();
  });

  it('ô chuỗi tính ngày có XP và ngày đã đóng băng, ngày chỉ có phút học không tính', () => {
    vi.setSystemTime(new Date(2026, 11, 17, 12));
    learnerStore.setState({ activity: { '2026-12-17': 600 } });
    progressStore.setState({ xpByDay: { '2026-12-15': 20 }, frozenDays: ['2026-12-16'] });
    show();
    const stats = within(screen.getByRole('list', { name: 'Số liệu của bạn' }));
    // 17/12 chỉ có 10 phút học, chưa xong bài: tính từ hôm qua (16 đóng băng, 15 có XP)
    expect(stats.getByText('2 ngày')).toBeTruthy();
    expect(stats.getByText('10 phút')).toBeTruthy();
    act(() => progressStore.setState({ xpByDay: { '2026-12-15': 20, '2026-12-17': 12 } }));
    expect(stats.getByText('3 ngày')).toBeTruthy();
  });

  it('hiện 4 số liệu: chuỗi ngày, phút học, từ đã thuộc, huy hiệu', () => {
    const today = dayKey(new Date());
    learnerStore.setState({
      activity: { [today]: 600 },
      srs: {
        a: { itemRef: 'a', front: 'a', back: 'a', source: 'dialect', ease: 250, intervalDays: 30, repetitions: 5, dueAt: new Date().toISOString() },
        b: { itemRef: 'b', front: 'b', back: 'b', source: 'dialect', ease: 250, intervalDays: 0, repetitions: 0, dueAt: new Date().toISOString() }
      }
    });
    progressStore.setState({ xpByDay: { [today]: 10 }, badges: { x: { at: '2026-11-01T00:00:00.000Z', seen: true } } });
    show();
    const stats = screen.getByRole('list', { name: 'Số liệu của bạn' });
    expect(within(stats).getAllByRole('listitem')).toHaveLength(4);
    const value = (label: string) => within(stats).getByText(label).parentElement?.textContent ?? '';
    expect(value('Chuỗi ngày')).toContain('1 ngày');
    expect(value('Phút học')).toContain('10 phút');
    expect(value('Từ đã thuộc')).toContain('1');
    expect(value('Huy hiệu')).toContain('1');
  });


  it('dùng bốn biểu tượng thật của bộ Cu Tít cho các ô số liệu', () => {
    const { container } = show();
    const statIcons = screen.getByRole('list', { name: 'Số liệu của bạn' }).querySelectorAll('svg use');
    expect(Array.from(statIcons, icon => icon.getAttribute('href'))).toEqual(['#cu-flag', '#cu-clock', '#cu-book', '#cu-stamp']);
    const face = container.querySelector('symbol[id="cu-clock"] circle');
    expect(face?.getAttribute('stroke')).toBe('#67565e');
    expect(face?.getAttribute('fill')).toBe('#badbcc');
  });

  it('đọc huy hiệu đã lưu, giữ huy hiệu chưa mở và có vùng cuộn dùng bàn phím', () => {
    progressStore.setState({ badges: { 'unit:u1': { at: '2026-12-11T00:00:00.000Z', seen: false }, tones80: { at: '2026-12-12T00:00:00.000Z', seen: true } } });
    const persisted = progressStore.getState().badges;
    show();
    const rail = within(screen.getByRole('list', { name: 'Sổ huy hiệu' }));
    expect(rail.getAllByText('Đã mở')).toHaveLength(2);
    expect(rail.getAllByRole('listitem')[0].getAttribute('data-earned')).toBe('true');
    expect(rail.getByText('Hoàn thành chương 1').parentElement?.getAttribute('data-earned')).toBe('true');
    expect(rail.getByText('Trí nhớ bền').parentElement?.getAttribute('data-earned')).toBe('false');
    expect(screen.getByRole('list', { name: 'Sổ huy hiệu' }).tabIndex).toBe(0);
    expect(progressStore.getState().badges).toBe(persisted);
  });

  it('biểu đồ XP lấy đúng 7 ngày địa phương, ngày trống bằng 0; có tên đọc được (EN)', () => {
    lang('en');
    vi.setSystemTime(new Date(2026, 11, 17, 12));
    progressStore.setState({ xpByDay: { '2026-12-10': 900, '2026-12-11': 12, '2026-12-17': 24, '2026-12-18': 800 } });
    show();
    const chart = screen.getByRole('list', { name: 'XP over the last 7 days' });
    const days = within(chart).getAllByRole('listitem');
    expect(days).toHaveLength(7);
    expect(days[0].querySelector('time')?.dateTime).toBe('2026-12-11');
    expect(days[0].querySelector('.sr-only')?.textContent).toContain('12 XP');
    expect(days[0].querySelector<HTMLElement>('.profile-xp-track > span')?.style.height).toBe('50%');
    expect(days[1].querySelector('.sr-only')?.textContent).toContain('0 XP');
    expect(days[6].querySelector('time')?.dateTime).toBe('2026-12-17');
    expect(days[6].querySelector('.sr-only')?.textContent).toContain('24 XP');
    expect(chart.textContent).not.toMatch(/900|800/);
    expect(screen.getByRole('list', { name: 'Badge collection' })).toBeTruthy();
  });

  it('có hai lối vào Tiến độ trong Hồ sơ, không lặp lại tab Bạn bè', () => {
    show();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/ban-be');
    expect(hrefs.filter(href => href === '/tien-do')).toHaveLength(2);
    expect(hrefs.filter(href => href === '/bat-dau')).toHaveLength(0);
    expect(hrefs).not.toContain('/cai-dat/quyen-rieng-tu');
  });

  it('có dòng "Trợ giúp & góp ý" trỏ tới /tro-giup (vi và en)', () => {
    show();
    const link = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/tro-giup')!;
    expect(link.textContent).toContain('Trợ giúp & góp ý');
    cleanup();
    lang('en');
    show();
    expect(screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/tro-giup')!.textContent).toContain('Help & feedback');
  });

  it('có dòng "Thi đua" trỏ tới /thi-dua (vi và en)', () => {
    show();
    const link = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/thi-dua')!;
    expect(link.textContent).toContain('Thi đua');
    cleanup();
    lang('en');
    show();
    expect(screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/thi-dua')!.textContent).toContain('Compete');
  });

  it('có góp ý chưa đọc => chấm đỏ ở dòng Góp ý (có chữ cho trình đọc màn hình); không có => không chấm', async () => {
    unreadFeedbackCount.mockResolvedValue(2);
    show();
    expect(await screen.findByText('Có tin mới')).toBeTruthy();
    cleanup();
    unreadFeedbackCount.mockResolvedValue(0);
    show();
    await waitFor(() => expect(unreadFeedbackCount).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Có tin mới')).toBeNull();
  });
});

describe('Đường dẫn Bạn bè trong Hồ sơ', () => {
  it('giữ Cài đặt, không nhân đôi Bạn bè hay hộp thư', () => {
    show();
    const links = screen.getAllByRole('link').map(a => a.getAttribute('href'));
    expect(links).not.toContain('/ban-be');
    expect(links).toContain('/cai-dat');
    expect(links).not.toContain('/tin-nhan');
  });
});
