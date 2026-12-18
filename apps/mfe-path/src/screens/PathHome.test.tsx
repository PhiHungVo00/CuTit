import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { PathHome } from './PathHome';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('../motivation/reminders', () => ({ syncReminders: vi.fn(async () => undefined), startGoalWatch: vi.fn() }));

const show = () =>
  render(
    <MemoryRouter>
      <PathHome />
    </MemoryRouter>
  );

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
});
afterEach(cleanup);

describe('Trang Học (P1-1)', () => {
  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [2, '2 days']
  ])('hiện đúng chuỗi %i ngày tại đầu trang tiếng Anh', (count, label) => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const activity = count === 0 ? {} : { [dayKey(today)]: 600 };
    if (count === 2) activity[dayKey(yesterday)] = 600;
    learnerStore.setState({ activity });
    render(<MemoryRouter><div id="path-head-slot" /><PathHome /></MemoryRouter>);
    expect(screen.getByLabelText(`${count}-day streak`).textContent).toBe(label);
  });

  it('không còn nút đổi ngôn ngữ (đã có ở Cài đặt)', () => {
    show();
    expect(screen.queryByRole('button', { name: /English|Switch the app/ })).toBeNull();
  });

  it('chuỗi/XP/đóng băng gọn trong một hàng chip nhỏ, vẫn đọc được bằng nhãn', () => {
    show();
    fireEvent.click(screen.getByText('Huy hiệu, tổng kết và nhắc học'));
    // Chuỗi ngày nằm ở đầu trang (portal vào khung của Home); trong bài kiểm này không có Home nên chỉ kiểm XP + đóng băng
    expect(screen.queryByTestId('streak')).toBeNull();
    expect(screen.getByTestId('xp').textContent).toBe("0");
    const chips = screen.getByRole('list', { name: 'Chuỗi ngày, điểm và đóng băng' });
    expect(chips.querySelectorAll('li').length).toBe(2);
    expect(screen.getByLabelText('Tổng điểm kinh nghiệm')).toBeTruthy();
  });

  it('nút chính vẫn là “Bắt đầu bài đầu tiên” và nằm trước các thẻ phụ', () => {
    show();
    const cta = screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ });
    const review = screen.getByRole('link', { name: /Ôn tập.*Lỗi gần đây/ });
    expect(review.getAttribute('href')).toBe('/on-tap');
    expect(review.textContent).not.toContain('(0)');
    expect(cta.compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('người mới học Nhập môn trước; người chọn bỏ qua vẫn mở được từng bài Nhập môn', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Nhập môn' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).getAttribute('href')).toBe('/bai-hoc/u0al1');

    act(() => learnerStore.getState().completeOnboarding({ level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north', skipIntro: true }));
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).getAttribute('href')).toBe('/bai-hoc/u1l1');
    expect(screen.getByRole('link', { name: /a và o/ }).getAttribute('href')).toBe('/bai-hoc/u0al1');
  });

  it.each([
    ['vi', 'CHẶNG 01 · 6 CÂU', 'CHẶNG 02 · 2 CÂU', 'CHẶNG 01 · 8 CÂU'],
    ['en', 'STOP 01 · 6 QUESTIONS', 'STOP 02 · 2 QUESTIONS', 'STOP 01 · 8 QUESTIONS']
  ] as const)('không tính thẻ dạy vào số câu trên lộ trình (%s)', (uiLanguage, first, second, regular) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    show();
    expect(screen.getByText(first)).toBeTruthy();

    act(() => progressStore.getState().completeLesson('u0al1', { total: 6, firstTryCorrect: 6 }));
    expect(screen.getByText(second)).toBeTruthy();

    act(() => learnerStore.getState().completeOnboarding({ level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north', skipIntro: true }));
    expect(screen.getByText(regular)).toBeTruthy();
  });

  it('marks the real next lesson on the path and moves it when progress is recorded', () => {
    show();
    const path = screen.getByRole('region', { name: 'Lộ trình A1' });
    const firstNext = path.querySelector('a[aria-current="step"]');

    expect(firstNext).not.toBeNull();
    const firstHref = firstNext?.getAttribute('href');
    act(() => progressStore.getState().completeLesson('u0al1', { total: 1, firstTryCorrect: 1 }));

    const next = path.querySelector('a[aria-current="step"]');
    expect(next).not.toBeNull();
    expect(next?.getAttribute('href')).not.toBe(firstHref);
    expect(path.querySelector('a[href="/bai-hoc/u0al1"]')?.textContent).toContain('Đã xong');
  });

  it.each([
    ['vi', 'Các chặng khác', 'Đã xong', 'Chưa học'],
    ['en', 'Other stops', 'Done', 'Not started']
  ] as const)('chỉ có một lối vào cho mỗi chặng trong chương hiện tại (%s)', (uiLanguage, label, done, open) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    progressStore.getState().completeLesson('u1l1', { total: 1, firstTryCorrect: 1 });
    show();

    const current = screen.getByRole('link', { current: 'step' });
    expect(current.getAttribute('href')).toBe('/bai-hoc/u1l2');
    const chapter = current.closest('section')!;
    const lessonLinks = within(chapter).getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('/bai-hoc/'));
    expect(lessonLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/bai-hoc/u1l2', '/bai-hoc/u1l1', '/bai-hoc/u1l3', '/bai-hoc/u1l4', '/bai-hoc/u1l5'
    ]);
    const stops = within(chapter).getByRole('list', { name: label });
    expect(within(stops).getByText(done)).toBeTruthy();
    expect(within(stops).getAllByText(open)).toHaveLength(3);
    expect(chapter.querySelector('a[href="/kiem-tra/u1"]')).toBeTruthy();
    expect(chapter.querySelector('details > summary')).toBeTruthy();
  });

  it.each([
    ['vi', 'Đã vượt', 'Đã xong', 'Bỏ qua'],
    ['en', 'Passed', 'Done', 'Skipped']
  ] as const)('đọc tiến độ đã lưu và giữ dấu từng bài trong chương đã vượt (%s)', async (uiLanguage, passed, done, skipped) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    const at = '2026-11-17T10:00:00.000Z';
    localStorage.setItem(progressStore.persist.getOptions().name!, JSON.stringify({
      version: 1,
      state: { testedOut: { u1: at }, lessons: { u1l1: { best: 1, times: 1, at } } }
    }));
    await progressStore.persist.rehydrate();
    show();

    expect(screen.getByRole('link', { current: 'step' }).getAttribute('href')).toBe('/bai-hoc/u2l1');
    const chapter = screen.getByText(passed, { exact: true }).closest('section')!;
    expect(within(chapter).queryByRole('group', { name: /chặng đã xong|stops done/ })).toBeNull();
    const completed = within(chapter).getByRole('link', { name: new RegExp(`${done}$`) });
    expect(completed.getAttribute('href')).toBe('/bai-hoc/u1l1');
    expect(completed.getAttribute('data-state')).toBe('done');
    const skippedLesson = within(chapter).getAllByRole('link', { name: new RegExp(`${skipped}$`) })[0];
    expect(skippedLesson.getAttribute('data-state')).toBe('skipped');
    expect(skippedLesson.querySelector('use')?.getAttribute('href')).toBe('#cu-train-flag');
  });
});
