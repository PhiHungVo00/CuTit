import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { dayKey, learnerStore } from '@vietlearning/state';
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
});

describe('ProgressScreen (M9, mở từ tab Hồ sơ)', () => {
  it.each(['vi', 'en'] as const)('giữ số liệu theo từng ngày trong biểu đồ, không lặp ô tóm tắt (%s)', (locale) => {
    lang(locale);
    learnerStore.setState({ activity: { [dayKey(new Date())]: 600 } });
    const { container } = show();
    expect(container.querySelector('.sample-metrics')).toBeNull();
    const table = screen.getByRole('region', { name: locale === 'vi' ? 'Phút học 7 ngày qua' : 'Minutes studied, last 7 days' });
    expect(table.textContent).toContain(locale === 'vi' ? 'Tổng cộng 10 phút' : '10 min in total');
    expect(table.querySelectorAll('.bars > div')).toHaveLength(7);
    expect(table.querySelector('.sr-only')?.textContent).toContain(locale === 'vi' ? '10 phút' : '10 min');
  });

  it('có thẻ SM-2 đến hạn thì có nút ôn và bấm vào bắt đầu phiên ôn (vi)', () => {
    learnerStore.setState({ srs: { a: card('a'), b: card('b') } });
    show();
    fireEvent.click(screen.getByRole('button', { name: /Ôn 2 thẻ/ }));
    expect(screen.queryByRole('button', { name: /Ôn 2 thẻ/ })).toBeNull();
  });

  it('chưa có thẻ: giữ giải thích nhưng bỏ lối trùng với Hồ sơ và Luyện tập (en)', () => {
    lang('en');
    const { container } = show();
    expect(container.querySelector('a[href="/cai-dat"], a[href="/bat-dau"], a[href="/phuong-ngu"], a[href="/luyen-tap"]')).toBeNull();
    expect(screen.getByText(/No cards yet/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Minutes studied/ })).toBeTruthy();
    expect(screen.queryByText(/Open study buddies/)).toBeNull();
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
