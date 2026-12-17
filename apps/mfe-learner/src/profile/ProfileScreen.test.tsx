import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { ProfileScreen } from './ProfileScreen';

const unreadFeedbackCount = vi.fn(async () => 0);
vi.mock('@vietlearning/api-client/feedback', () => ({
  unreadFeedbackCount: () => unreadFeedbackCount(),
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
  unreadFeedbackCount.mockReset();
  unreadFeedbackCount.mockResolvedValue(0);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  learnerStore.getState().reset();
  progressStore.getState().resetProgress();
});

describe('ProfileScreen (phương án B)', () => {
  it('dùng “1 day” cho cả huy hiệu và ô số liệu trong tiếng Anh', () => {
    lang('en');
    learnerStore.setState({ activity: { [dayKey(new Date())]: 600 } });
    show();
    expect(screen.getByRole('link', { name: '1 day' }).getAttribute('href')).toBe('/tien-do');
    expect(within(screen.getByRole('list', { name: 'Your numbers' })).getByText('1 day')).toBeTruthy();
  });

  it('cả huy hiệu và ô chuỗi tính ngày chỉ có XP, ngày đã đóng băng, không cộng phút ảo', () => {
    vi.setSystemTime(new Date(2026, 11, 17, 12));
    learnerStore.setState({ activity: { '2026-12-17': 600 } });
    progressStore.setState({ xpByDay: { '2026-12-15': 20 }, frozenDays: ['2026-12-16'] });
    show();
    const stats = within(screen.getByRole('list', { name: 'Số liệu của bạn' }));
    expect(screen.getByRole('link', { name: '3 ngày' })).toBeTruthy();
    expect(stats.getByText('3 ngày')).toBeTruthy();
    expect(stats.getByText('10 phút')).toBeTruthy();
    act(() => progressStore.setState({ frozenDays: [] }));
    expect(screen.getByRole('link', { name: '1 ngày' })).toBeTruthy();
    expect(stats.getByText('1 ngày')).toBeTruthy();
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
    progressStore.setState({ badges: { x: { at: '2026-11-01T00:00:00.000Z', seen: true } } });
    show();
    const stats = screen.getByRole('list', { name: 'Số liệu của bạn' });
    expect(within(stats).getAllByRole('listitem')).toHaveLength(4);
    const value = (label: string) => within(stats).getByText(label).parentElement?.textContent ?? '';
    expect(value('Chuỗi ngày')).toContain('1 ngày');
    expect(value('Phút học')).toContain('10 phút');
    expect(value('Từ đã thuộc')).toContain('1');
    expect(value('Huy hiệu')).toContain('1');
  });

  it('mục cuối của danh sách là Cài đặt, trỏ tới /cai-dat (vi và en)', () => {
    show();
    let links = screen.getAllByRole('link');
    expect(links[links.length - 1].textContent).toContain('Cài đặt');
    expect(links[links.length - 1].getAttribute('href')).toBe('/cai-dat');
    cleanup();
    lang('en');
    show();
    links = screen.getAllByRole('link');
    expect(links[links.length - 1].textContent).toContain('Settings');
  });

  it('có lối vào Bạn bè và Tiến độ', () => {
    show();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/ban-be');
    expect(hrefs).toContain('/tien-do');
  });

  it('có dòng "Góp ý / Báo lỗi" trỏ tới /gop-y (vi và en)', () => {
    show();
    const link = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/gop-y')!;
    expect(link.textContent).toContain('Góp ý / Báo lỗi');
    cleanup();
    lang('en');
    show();
    expect(screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/gop-y')!.textContent).toContain('Feedback / Report a bug');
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
  it('giữ lối vào Bạn bè và Cài đặt, không nhân đôi hộp thư', () => {
    show();
    const links = screen.getAllByRole('link').map(a => a.getAttribute('href'));
    expect(links).toContain('/ban-be');
    expect(links).toContain('/cai-dat');
    expect(links).not.toContain('/tin-nhan');
  });
});
