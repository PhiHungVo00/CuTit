import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getCourse } from '@vietlearning/content';
import { defaultVisible } from '../path/visibility';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { PathHome } from './PathHome';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('../motivation/reminders', async (original) => ({
  ...await original<typeof import('../motivation/reminders')>(),
  syncReminders: vi.fn(async () => undefined),
  startGoalWatch: vi.fn()
}));
const requestPermission = vi.fn(async () => true);
const schedule = vi.fn(async () => undefined);
vi.mock('@vietlearning/native', async (original) => ({
  ...await original<typeof import('@vietlearning/native')>(),
  getLocalReminders: () => ({ supported: () => true, requestPermission, schedule, cancelAll: vi.fn(async () => undefined) })
}));

const show = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <div id="path-head-slot" /><PathHome showPlacement />
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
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

  it('đặt chuỗi, XP và vòng mục tiêu ở đầu trang, không lặp lại Nhịp hôm nay', async () => {
    show();
    const header = document.getElementById('path-head-slot')!;
    expect(within(header).getByTestId('streak').textContent).toBe('0');
    expect(within(header).getByTestId('xp').textContent).toBe('0');
    expect(within(header).getByLabelText('Tổng điểm kinh nghiệm')).toBeTruthy();
    expect(within(header).getByRole('progressbar', { name: 'Hôm nay 0/10 phút' }).getAttribute('aria-valuenow')).toBe('0');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Huy hiệu' }));
      await import('./PathInfo');
    });
    expect(await screen.findByLabelText(/Số lần đóng băng chuỗi đang có/)).toBeTruthy();
    expect(screen.queryByText('NHỊP HỌC HÔM NAY')).toBeNull();
  });

  it('nút chính vẫn là “Bắt đầu bài đầu tiên”, hàng nút phụ nằm trước bản đồ', () => {
    show();
    const cta = screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ });
    const review = screen.getByRole('link', { name: 'Ôn tập' });
    expect(review.getAttribute('href')).toBe('/on-tap');
    expect(review.textContent).not.toContain('(0)');
    expect(review.querySelector('small')).toBeNull();
    expect(review.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(review.parentElement!.querySelector('.cta')).toBeNull();
    expect(within(review.parentElement!).queryByRole('button', { name: 'Miền khác' })).toBeNull();
  });

  it('người mới học Nhập môn trước; người chọn bỏ qua vẫn mở được từng bài Nhập môn', async () => {
    show();
    expect(screen.getByRole('heading', { name: 'Nhập môn' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).getAttribute('href')).toBe('/bai-hoc/u0al1');

    act(() => learnerStore.getState().completeOnboarding({ level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north', skipIntro: true }));
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).getAttribute('href')).toBe('/bai-hoc/u1l1');
    const intro = document.querySelector<HTMLElement>('section[aria-labelledby=ct-u0a]')!;
    const details = intro.querySelector('details')!;
    expect(details.open).toBe(false);
    details.open = true;
    fireEvent(details, new Event('toggle'));
    fireEvent.click(await within(intro).findByRole('button', { name: /a và o/ }));
    expect((await screen.findByRole('link', { name: 'Vẫn học' })).getAttribute('href')).toBe('/bai-hoc/u0al1');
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
    ['vi', 'Các chặng khác', 'Đã xong', 'Chưa học', 'Học trước bài này?', 'Vẫn học', 'Để sau'],
    ['en', 'Other stops', 'Done', 'Not started', 'Study this lesson early?', 'Study anyway', 'Not now']
  ] as const)('vẽ đủ chặng trong chương, không lặp danh sách và không khóa cứng (%s)', async (uiLanguage, label, done, open, earlyTitle, anyway, later) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    progressStore.getState().completeLesson('u1l1', { total: 1, firstTryCorrect: 1 });
    show();

    const current = screen.getByRole('link', { current: 'step' });
    expect(current.getAttribute('href')).toBe('/bai-hoc/u1l2');
    const chapter = current.closest('section')!;
    const stops = [...chapter.querySelectorAll<HTMLElement>('[data-lesson]')];
    expect(stops.map((stop) => stop.dataset.lesson)).toEqual(['u1l1', 'u1l2', 'u1l3', 'u1l4', 'u1l5']);
    expect(stops[0]?.textContent).toContain(done);
    expect(stops.slice(2).every((stop) => stop.textContent?.includes(open))).toBe(true);
    expect(within(chapter).queryByText(label)).toBeNull();
    expect(chapter.querySelector('a[href="/kiem-tra/u1"]')).toBeTruthy();
    expect(within(chapter).getByRole('button', { name: uiLanguage === 'vi' ? 'Miền khác' : 'Dialects' })).toBeTruthy();

    const trigger = stops[2]!;
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: earlyTitle });
    expect(within(dialog).getByRole('link', { name: anyway }).getAttribute('href')).toBe('/bai-hoc/u1l3');
    const xpBefore = screen.getByTestId('xp').textContent;
    fireEvent.click(within(dialog).getByRole('button', { name: later }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByTestId('xp').textContent).toBe(xpBefore);
    expect(current.getAttribute('href')).toBe('/bai-hoc/u1l2');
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
    const details = chapter.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    const completed = await within(chapter).findByRole('link', { name: new RegExp(`${done}$`) });
    expect(completed.getAttribute('href')).toBe('/bai-hoc/u1l1');
    expect(completed.getAttribute('data-state')).toBe('done');
    const skippedLesson = within(chapter).getAllByRole('link', { name: new RegExp(`${skipped}$`) })[0];
    expect(skippedLesson.getAttribute('data-state')).toBe('skipped');
    expect(skippedLesson.querySelector('use')?.getAttribute('href')).toBe('#cu-train-flag');
  });
  const unit1 = getCourse().units.find((unit) => unit.id === 'u1')!;
  const lessonIds = unit1.lessons.filter(defaultVisible).map((lesson) => lesson.id);
  const complete = (ids: string[]) => ids.forEach((id) => {
    progressStore.getState().completeLesson(id, { total: 1, firstTryCorrect: 1 });
  });

  it.each([0, 1, 3])('thẻ Học tiếp thay đúng chặng, không có nút lặp (%i bài đã xong)', (done) => {
    learnerStore.getState().completeOnboarding({ level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north', skipIntro: true });
    complete(lessonIds.slice(0, done));
    show();
    const link = screen.getByRole('link', { current: 'step' });
    const chapter = link.closest('section')!;
    const rows = [...chapter.querySelectorAll<HTMLElement>('[data-lesson]')];
    expect(rows.map((row) => row.dataset.lesson)).toEqual(lessonIds);
    expect(link).toBe(rows[done]);
    expect(rows[done]?.closest('.ct-map-row')?.querySelectorAll('[data-lesson]')).toHaveLength(1);
    expect(rows.slice(0, done).every((row) => row.textContent?.includes('Đã xong'))).toBe(true);
  });

  it('xong cả chương giữ bưu thiếp và chuyển thẻ Học tiếp lên bài đầu chương sau', async () => {
    complete(lessonIds);
    show();
    expect(screen.getByRole('link', { current: 'step' }).getAttribute('href')).toBe('/bai-hoc/u2l1');
    const chapter = screen.getByRole('region', { name: unit1.title });
    const details = chapter.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(await within(chapter).findByText('Đã nhận bưu thiếp')).toBeTruthy();
    expect(within(chapter).getAllByText('Đã xong')).toHaveLength(lessonIds.length);
    expect(chapter.querySelector('a[href="/kiem-tra/u1"]')).toBeNull();
    expect(chapter.querySelector('[id="current-mission"]')).toBeNull();
  });

  it.each([
    ['vi', /Ôn tập.*2 thẻ đến hạn/, 'Sổ xưng hô', 'Miền khác', 'Tiến độ', 'Huy hiệu', /Bưu thiếp chương/, 'Miền khác nói thế nào?', 'Tổng kết tuần', /Huy hiệu \(/, 'Mục tiêu & nhắc học', 'Nhắc học mỗi ngày', 'Bật nhắc', /Đang bật/, 'Hôm nay 7/10 phút', /Số lần đóng băng chuỗi đang có: 1/],
    ['en', /Review.*Cards due: 2/, 'Guide', 'Dialects', 'Progress', 'Badges', /Chapter .* postcard/, 'How do other regions say it?', 'Weekly summary', /Badges \(/, 'Goal & reminders', 'Daily reminder', 'Turn on reminders', /On ·/, 'Today 7/10 min', /Streak freezes available: 1/]
  ] as const)('giữ các lối ôn, tra cứu, bưu thiếp, miền, tổng kết, huy hiệu và mục tiêu/nhắc học (%s)',
    async (uiLanguage, review, address, dialectButton, progress, extras, postcard, dialect, week, badges, settings, reminder, enable, enabled, goalLabel, freezeLabel) => {
      learnerStore.getState().setPreferences({ uiLanguage });
      progressStore.setState({ freezes: 1 });
      learnerStore.getState().addStudyTime(7 * 60);
      for (const id of ['due-a', 'due-b']) learnerStore.getState().addCard({ itemRef: id, front: id, back: id, source: 'drill' }, new Date(2020, 1, 1));
      complete(lessonIds.slice(0, 1));
      show();

      const reviewLink = screen.getByRole('link', { name: review });
      expect(reviewLink.getAttribute('href')).toBe('/on-tap');
      expect(reviewLink.querySelector('small')?.textContent).toBe('2');
      expect(screen.getByRole('link', { name: address }).getAttribute('href')).toBe('/xung-ho');
      expect(screen.getByRole('link', { name: progress }).getAttribute('href')).toBe('/tien-do');
      expect(reviewLink.parentElement?.children).toHaveLength(5);
      expect(document.querySelector('.ct-fine')).toBeNull();
      expect(screen.getByText(postcard)).toBeTruthy();
      expect(document.querySelector('a[href="/kiem-tra/u1"]')).toBeTruthy();
      expect(screen.getByRole('progressbar', { name: goalLabel }).getAttribute('aria-valuenow')).toBe('70');
      const dialectTrigger = screen.getByRole('button', { name: dialectButton });
      fireEvent.click(dialectTrigger);
      const dialectDialog = await screen.findByRole('dialog', { name: dialect });
      const dialectTable = within(dialectDialog).getByRole('table', { name: dialect });
      expect(within(dialectTable).getAllByRole('columnheader')).toHaveLength(3);
      expect(within(dialectTable).getAllByRole('button').length).toBeGreaterThanOrEqual(3);

      expect(dialectDialog.contains(document.activeElement)).toBe(true);
      fireEvent(dialectDialog, new Event('cancel', { bubbles: true, cancelable: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(dialectTrigger);

      const extrasTrigger = screen.getByRole('button', { name: extras });
      fireEvent.click(extrasTrigger);
      const infoDialog = await screen.findByRole('dialog', { name: extras });
      expect(infoDialog.contains(document.activeElement)).toBe(true);
      expect(infoDialog.querySelectorAll('.ct-week li')).toHaveLength(7);
      expect(infoDialog.querySelector('.ct-fine')).toBeTruthy();
      expect(infoDialog.querySelector('a[href="/bat-dau"]')).toBeTruthy();
      expect(screen.getByLabelText(freezeLabel)).toBeTruthy();
      expect(await screen.findByRole('heading', { name: week })).toBeTruthy();
      const badgesDetails = screen.getByText(badges).closest('details')!;
      badgesDetails.open = true;
      expect(within(badgesDetails).getByRole('list')).toBeTruthy();

      const setting = await screen.findByText(settings);
      const detail = setting.closest('details')!;
      detail.open = true;
      expect(screen.getByRole('heading', { name: reminder })).toBeTruthy();
      expect(requestPermission).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: enable }));
      expect(await screen.findByText(enabled)).toBeTruthy();
      expect(requestPermission).toHaveBeenCalledOnce();
      expect(schedule).toHaveBeenCalledOnce();
      expect(progressStore.getState().reminder.enabled).toBe(true);
      fireEvent(infoDialog, new Event('cancel', { bubbles: true, cancelable: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(extrasTrigger);
    }
  );

  it.each(['#ct-week-sum', '#ct-goal', '#ct-reminder'])('mở đúng phần thông tin từ %s', async (hash) => {
    show('/' + hash);
    const dialog = await screen.findByRole('dialog', { name: 'Huy hiệu' });
    expect(dialog.querySelector(hash)).toBeTruthy();
    if (hash !== '#ct-week-sum') expect(dialog.querySelector<HTMLDetailsElement>('#ct-goal')?.open).toBe(true);
  });
});
