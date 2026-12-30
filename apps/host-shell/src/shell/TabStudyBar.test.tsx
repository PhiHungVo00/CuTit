// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import TabStudyBar from './TabStudyBar';

beforeEach(() => {
  learnerStore.getState().reset();
  progressStore.getState().resetProgress();
});
afterEach(cleanup);

describe('Thanh Chuỗi ngày và XP', () => {
  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [2, '2 days']
  ])('hiện đúng chuỗi %i ngày tại đầu trang tiếng Anh', (count, label) => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    // Chuỗi chỉ tính ngày có XP (xong bài); phút học thêm vào không đổi số ngày
    const xpByDay: Record<string, number> = count === 0 ? {} : { [dayKey(today)]: 5 };
    if (count === 2) xpByDay[dayKey(yesterday)] = 5;
    learnerStore.setState({ activity: { [dayKey(today)]: 600 } });
    progressStore.setState({ xpByDay });
    render(<MemoryRouter><TabStudyBar /></MemoryRouter>);
    const link = screen.getByRole('link', { name: `See progress: ${label} ${count * 5} XP` });
    expect(link.getAttribute('href')).toBe('/tien-do');
    expect(within(link).getByTestId('streak').parentElement?.textContent).toBe(label);
  });

  it('dữ liệu XP thật và nhãn đích tiếng Việt dùng chung', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    progressStore.getState().addXp(23);
    render(<MemoryRouter><TabStudyBar /></MemoryRouter>);
    expect(within(screen.getByRole('link', { name: /^Xem tiến độ:/ })).getByTestId('xp').textContent).toBe('23');
    const bell = screen.getByRole('link', { name: 'Thông báo' });
    expect(bell.getAttribute('href')).toBe('/thong-bao');
    expect(bell.querySelector('svg')).toBeTruthy();
  });
});
