import { act, cleanup, render, screen } from '@testing-library/react';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DailyQuest from './DailyQuest';

const noon = new Date(2026, 10, 18, 12);
const show = () => render(<MemoryRouter><DailyQuest /></MemoryRouter>);
const progress = () => screen.getByRole('progressbar').getAttribute('aria-valuenow');
const lesson = (total: number, at = new Date(), preview = true) => progressStore.getState().completeLesson('unit-test', { total, firstTryCorrect: 0 }, at, preview);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(noon);
  progressStore.getState().resetProgress();
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('đếm bài đã học, không tính phút, XP, kiểm tra vượt, hôm qua hay lần bỏ tất cả câu hỏi', () => {
  show();
  expect(progress()).toBe('0');
  expect(screen.getByRole('link', { name: 'Vào lộ trình' }).getAttribute('href')).toBe('/');
  act(() => {
    learnerStore.getState().addStudyTime(600);
    progressStore.getState().addXp(200);
    progressStore.getState().passTestOut('old-unit');
    lesson(2, new Date(2026, 10, 17, 12));
    lesson(0);
    lesson(3, new Date(), false);
  });
  expect(progress()).toBe('0');
  // Tất cả lượt vẫn vào tổng kết cũ như trước, không dùng các số này để báo nhiệm vụ đã xong.
  expect(progressStore.getState().lessonsByDay[dayKey(noon)]).toBe(2);
  act(() => { lesson(5); });
  expect(progress()).toBe('1');
  expect(screen.getByRole('status').textContent).toMatch('Đã hoàn thành hôm nay');
  act(() => { lesson(5); });
  expect(progress()).toBe('1');
});

it('đọc lại ngày địa phương khi màn vẫn mở hoặc khi quay lại sau giờ ngủ', () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.setSystemTime(new Date(2026, 10, 18, 23, 59, 59));
  lesson(3);
  show();
  expect(progress()).toBe('1');
  act(() => { vi.advanceTimersByTime(1020); });
  expect(progress()).toBe('0');
  act(() => { lesson(2); });
  expect(progress()).toBe('1');
  act(() => { hidden.mockReturnValue(true); document.dispatchEvent(new Event('visibilitychange')); });
  vi.setSystemTime(new Date(2026, 10, 20, 8));
  act(() => { hidden.mockReturnValue(false); document.dispatchEvent(new Event('visibilitychange')); });
  expect(progress()).toBe('0');
});

it('song ngữ, trạng thái ngay khi đọc lại, và không dùng điểm của hồ sơ đã đổi', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  lesson(1);
  const before = progressStore.getState().xpByDay[dayKey(noon)];
  const first = show();
  expect(screen.getByRole('heading', { name: 'Today’s quest' })).toBeTruthy();
  expect(screen.getByRole('status').textContent).toMatch('Done for today');
  expect(progressStore.getState().xpByDay[dayKey(noon)]).toBe(before);
  first.unmount();
  show();
  expect(progress()).toBe('1');
  act(() => { progressStore.getState().resetProgress(); });
  expect(progress()).toBe('0');
  expect(screen.getByRole('link', { name: 'Open learning path' })).toBeTruthy();
});
