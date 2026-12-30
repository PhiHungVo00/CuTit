import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { ProgressScreen } from './ProgressScreen';

const lang = (uiLanguage: 'vi' | 'en') => learnerStore.getState().setPreferences({ uiLanguage });
const show = () =>
  render(
    <MemoryRouter>
      <ProgressScreen />
    </MemoryRouter>
  );
const card = (n: string) => ({ itemRef: n, front: n, back: n, source: 'dialect' as const, ease: 250, intervalDays: 0, repetitions: 0, dueAt: new Date(Date.now() - 1000).toISOString() });

beforeEach(() => lang('vi'));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  learnerStore.getState().reset();
  progressStore.getState().resetProgress();
});

describe('ProgressScreen (M9, mở từ tab Hồ sơ)', () => {
  it('dùng “1 day” trong tiếng Anh khi chuỗi học có đúng một ngày', () => {
    lang('en');
    learnerStore.setState({ activity: { [dayKey(new Date())]: 600 } });
    progressStore.setState({ xpByDay: { [dayKey(new Date())]: 10 } });
    show();
    expect(screen.getByText('1 day')).toBeTruthy();
  });

  it('vào thẳng Tiến độ: tính tới hôm qua nếu hôm nay chưa học và cập nhật khi có XP', () => {
    vi.setSystemTime(new Date(2026, 11, 17, 0, 1));
    lang('en');
    progressStore.setState({ xpByDay: { '2026-12-15': 5 }, frozenDays: ['2026-12-16'] });
    show();
    expect(screen.getByText('2 days')).toBeTruthy();
    expect(screen.getByText('0 min')).toBeTruthy();
    act(() => progressStore.getState().addXp(5));
    expect(screen.getByText('3 days')).toBeTruthy();
    expect(screen.getByText('0 min')).toBeTruthy();
    expect(progressStore.getState().frozenDays).toEqual(['2026-12-16']);
  });

  it('có thẻ SM-2 đến hạn thì có nút ôn và bấm vào bắt đầu phiên ôn (vi)', () => {
    learnerStore.setState({ srs: { a: card('a'), b: card('b') } });
    show();
    fireEvent.click(screen.getByRole('button', { name: /Ôn 2 thẻ/ }));
    expect(screen.queryByRole('button', { name: /Ôn 2 thẻ/ })).toBeNull();
  });

  it('chưa có thẻ: một lối sang Luyện tập, không lặp Cài đặt và Phương ngữ, giữ xếp lớp ở cuối (en)', () => {
    lang('en');
    const { container } = show();
    expect(container.querySelector('a[href="/cai-dat"], a[href="/phuong-ngu"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Go practise' }).getAttribute('href')).toBe('/luyen-tap-chung');
    expect([...container.querySelectorAll('a')].at(-1)?.getAttribute('href')).toBe('/bat-dau');
    expect(screen.getByRole('heading', { name: /Minutes studied/ })).toBeTruthy();
    expect(screen.queryByText(/Open study buddies/)).toBeNull();
  });

  it('cộng 7 ngày × 29 giây rồi làm tròn tổng thành 3 phút', () => {
    vi.setSystemTime(new Date(2026, 11, 17, 12));
    lang('en');
    const activity = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [dayKey(new Date(2026, 11, 17 - i)), 29])
    );
    learnerStore.setState({ activity: { ...activity, '2026-12-10': 600 } });
    show();
    expect(screen.getByText('3 min')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Start now' })).toBeNull();
  });

  it('có học chưa tới nửa phút thì tổng vẫn là 0 nhưng không hiện lời mời học', () => {
    vi.setSystemTime(new Date(2026, 11, 17, 12));
    learnerStore.setState({ activity: { '2026-12-17': 29 } });
    show();
    expect(screen.queryByRole('heading', { name: 'Chưa có phút học nào' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Học ngay' })).toBeNull();
  });

  it('tuần này chưa học phút nào => Cu Tít + lời mời thay cho biểu đồ trống; có phút học thì vẽ biểu đồ', () => {
    const { container } = show();
    expect(screen.getByRole('heading', { name: 'Chưa có phút học nào' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Học ngay' }).getAttribute('href')).toBe('/');
    expect(container.querySelectorAll('.mock-empty img[src*="cutit-suy-nghi"]').length).toBeGreaterThan(0);
    cleanup();
    learnerStore.setState({ activity: { [dayKey(new Date())]: 720 } });
    show();
    expect(screen.queryByRole('heading', { name: 'Chưa có phút học nào' })).toBeNull();
  });
});
