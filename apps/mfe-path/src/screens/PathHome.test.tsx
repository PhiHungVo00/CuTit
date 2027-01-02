import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { BUNDLED, getCourse, setContentSource } from '@vietlearning/content';
import { defaultVisible } from '../path/visibility';
import { learnerStore } from '@vietlearning/state';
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
      <div id="path-head-slot" /><PathHome /><LocationHash />
    </MemoryRouter>
  );

function LocationHash() {
  const { hash, pathname } = useLocation();
  return <output data-testid="location-hash" data-pathname={pathname}>{hash}</output>;
}

async function pickChapter(name: RegExp, en = false) {
  const trigger = screen.getByRole('button', { name: en ? /^Chapter \d/ : /^Chương \d/ });
  fireEvent.click(trigger);
  const list = await screen.findByRole('dialog', { name: en ? 'Chapters' : 'Chương' });
  fireEvent.click(within(list).getByRole('button', { name }));
  expect(document.activeElement).toBe(trigger);
}

async function openMore(en = false) {
  const name = en ? 'More' : 'Thêm';
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.findByRole('dialog', { name });
}

beforeEach(() => {
  vi.clearAllMocks();
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
});
afterEach(cleanup);

// Nạp sẵn các mảnh còn thuộc màn Học, giữ nguyên thời gian chờ và hành vi tải lười của app.
beforeAll(async () => {
  await Promise.all([import('./PathInfo'), import('./EarlyLessonDialog'), import('../motivation/Motivation')]);
});


describe('Trang Học (P1-1)', () => {
  it('đặt lịch nhắc sau lần vẽ đầu của bản đồ', async () => {
    const { syncReminders, startGoalWatch } = await import('../motivation/reminders');
    let emitPaint: (() => void) | undefined;
    class FakeObserver {
      constructor(callback: PerformanceObserverCallback) {
        emitPaint = () =>
          callback(
            { getEntriesByType: () => [{ name: 'first-contentful-paint' }] } as unknown as PerformanceObserverEntryList,
            this as unknown as PerformanceObserver
          );
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('PerformanceObserver', FakeObserver);
    try {
      show();
      expect(screen.getByRole('button', { name: /^Chương \d/ })).toBeTruthy();
      expect(syncReminders).not.toHaveBeenCalled();
      expect(startGoalWatch).not.toHaveBeenCalled();
      act(() => emitPaint?.());
    } finally {
      vi.unstubAllGlobals();
    }
    await vi.waitFor(() => expect(syncReminders).toHaveBeenCalledTimes(1));
    expect(startGoalWatch).toHaveBeenCalledTimes(1);
  });

  it('không còn nút đổi ngôn ngữ (đã có ở Cài đặt)', () => {
    show();
    expect(screen.queryByRole('button', { name: /English|Switch the app/ })).toBeNull();
  });

  it('giữ vòng mục tiêu ở đầu trang; không vẽ lại số liệu của thanh chung', async () => {
    show();
    const header = document.getElementById('path-head-slot')!;
    expect(within(header).queryByTestId('streak')).toBeNull();
    expect(within(header).queryByTestId('xp')).toBeNull();
    expect(within(header).getByRole('progressbar', { name: 'Hôm nay 0/10 phút' }).getAttribute('aria-valuenow')).toBe('0');
    const more = await openMore();
    fireEvent.click(within(more).getByRole('button', { name: 'Huy hiệu & nhắc học' }));
    expect(await screen.findByLabelText(/Số lần đóng băng chuỗi đang có/)).toBeTruthy();
    expect(screen.queryByText('NHỊP HỌC HÔM NAY')).toBeNull();
  });

  it('nút chính vẫn là “Bắt đầu bài đầu tiên”, hàng nút phụ nằm ngay dưới bản đồ', () => {
    show();
    const cta = screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ });
    const review = screen.getByRole('link', { name: 'Ôn tập' });
    expect(review.getAttribute('href')).toBe('/on-tap');
    expect(review.textContent).not.toContain('(0)');
    expect(review.querySelector('small')).toBeNull();
    expect(cta.closest('.ct-map')?.nextElementSibling).toBe(review.parentElement);
    expect(review.parentElement!.querySelector('.cta')).toBeNull();
    expect(review.parentElement!.children).toHaveLength(2);
    expect(within(review.parentElement!).getByRole('button', { name: 'Thêm' })).toBeTruthy();
    expect(document.querySelectorAll('.ct-chapters .world')).toHaveLength(1);
    expect(document.querySelector('.ct-chapters details')).toBeNull();
  });

  it('Thêm giữ Tiến độ và Xếp lớp cho người mới, đóng bảng khi điều hướng', async () => {
    show();
    const more = await openMore();
    expect(more.querySelector('a[href="/xung-ho"], a[href="/phuong-ngu"]')).toBeNull();
    expect(within(more).getByRole('link', { name: 'Làm quen & xếp lớp' }).getAttribute('href')).toBe('/bat-dau');
    expect(within(more).queryByRole('button', { name: 'Miền khác nói thế nào?' })).toBeNull();
    fireEvent.click(within(more).getByRole('link', { name: 'Tiến độ' }));
    expect(screen.queryByRole('dialog', { name: 'Thêm' })).toBeNull();
    expect(screen.getByTestId('location-hash').getAttribute('data-pathname')).toBe('/tien-do');
  });

  it.each([
    ['vi', 'Đã biết chút tiếng Việt? Làm bài xếp lớp'],
    ['en', 'Know some Vietnamese? Take the placement test']
  ] as const)('người mới có lối xếp lớp ngay dưới nút bắt đầu (%s)', (uiLanguage, label) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    show();
    const link = screen.getByRole('link', { name: label });
    expect(link.previousElementSibling?.getAttribute('data-tour')).toBe('home-lesson');
    fireEvent.click(link);
    expect(screen.getByTestId('location-hash').getAttribute('data-pathname')).toBe('/bat-dau');
  });

  it.each(['đã học', 'đã xếp lớp'])('ẩn lời mời xếp lớp khi %s', (stage) => {
    show();
    const placement = () => screen.queryByRole('link', { name: /^Đã biết chút tiếng Việt/ });
    expect(placement()).toBeTruthy();
    act(() => {
      if (stage === 'đã học') progressStore.getState().completeLesson('u0al1', { total: 1, firstTryCorrect: 1 });
      else learnerStore.getState().completeOnboarding({ level: 1, goal: 'daily', nativeLang: 'en', dialect: 'north' });
    });
    expect(placement()).toBeNull();
  });

  it('người mới học Nhập môn trước; người chọn bỏ qua vẫn mở được từng bài Nhập môn', async () => {
    const { container } = show();
    const mapCast = () => container.querySelector('section.world img.cast')!;
    expect(mapCast().getAttribute('loading')).toBe('eager');
    expect(mapCast().getAttribute('fetchpriority')).toBe('high');
    expect(mapCast().getAttribute('decoding')).toBe('sync');
    expect(screen.getByRole('heading', { name: 'Nhập môn' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).getAttribute('href')).toBe('/bai-hoc/u0al1');

    act(() => learnerStore.getState().completeOnboarding({ level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north', skipIntro: true }));
    expect(mapCast().getAttribute('loading')).toBe('lazy');
    expect(mapCast().getAttribute('fetchpriority')).toBeNull();
    expect(mapCast().getAttribute('decoding')).toBe('async');
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ }).getAttribute('href')).toBe('/bai-hoc/u1l1');
    expect(screen.queryByRole('region', { name: 'Nguyên âm' })).toBeNull();
    await pickChapter(/^Nguyên âm/);
    const intro = screen.getByRole('region', { name: 'Nguyên âm' });
    fireEvent.click(await within(intro).findByRole('button', { name: /a và o/ }));
    expect((await screen.findByRole('link', { name: 'Vẫn học' })).getAttribute('href')).toBe('/bai-hoc/u0al1');
  });

  it.each([
    ['vi', 'CHẶNG 01 · 8 CÂU', 'CHẶNG 02 · 2 CÂU', 'CHẶNG 01 · 8 CÂU'],
    ['en', 'STOP 01 · 8 QUESTIONS', 'STOP 02 · 2 QUESTIONS', 'STOP 01 · 8 QUESTIONS']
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
    ['vi', 'CHẶNG 07 · 12 CHỮ/DẤU', 'Đang làm dở: xong 1/12 chữ/dấu'],
    ['en', 'STOP 07 · 12 LETTERS/MARKS', 'In progress: 1/12 letters/marks']
  ] as const)('đếm thẻ tô và làm tiếp từ vị trí đã lưu (%s)', (uiLanguage, total, resume) => {
    learnerStore.getState().setPreferences({ uiLanguage, dialect: 'north' });
    for (const lesson of getCourse().units.find(({ id }) => id === 'u0a')!.lessons.slice(0, 6)) {
      progressStore.getState().completeLesson(lesson.id, { total: 1, firstTryCorrect: 1 });
    }
    const key = 'cutit:phien-do:v1:bai:u0al7';
    localStorage.setItem(key, JSON.stringify({
      at: Date.now(), fp: 'trace:a#mien:north', state: { pos: 1, firstTry: {}, skipped: [], pending: [] }
    }));
    try {
      show();
      expect(screen.getByRole('link', { current: 'step' }).getAttribute('href')).toBe('/bai-hoc/u0al7');
      expect(screen.getByText(total)).toBeTruthy();
      expect(screen.getByText(resume)).toBeTruthy();
    } finally {
      localStorage.removeItem(key);
    }
  });

  it.each([
    ['vi', 'CHẶNG 01 · 2 CHỮ/DẤU', 'Đang làm dở: xong 1/2 chữ/dấu'],
    ['en', 'STOP 01 · 2 LETTERS/MARKS', 'In progress: 1/2 letters/marks']
  ] as const)('đếm thẻ tô traceLetter và làm tiếp từ vị trí đã lưu (%s)', (uiLanguage, total, resume) => {
    const fixture = structuredClone(BUNDLED);
    fixture.letters.push(
      { id: 'l9001', glyph: 'f', kind: 'consonant', sound: 'ép', reviewed: true, traceGuide: { width: 440, strokes: ['M 150 240 L 150 500'] } },
      { id: 'l9002', glyph: 'j', kind: 'consonant', sound: 'gi', reviewed: true, traceGuide: { width: 440, strokes: ['M 150 240 L 150 500'] } }
    );
    fixture.course.units[0]!.lessons[0]!.exercises = [
      { type: 'traceLetter', letter: 'l9001' },
      { type: 'traceLetter', letter: 'l9002' }
    ];
    setContentSource(fixture);
    learnerStore.getState().setPreferences({ uiLanguage, dialect: 'north' });
    const key = 'cutit:phien-do:v1:bai:u0al1';
    localStorage.setItem(key, JSON.stringify({
      at: Date.now(), fp: 'traceLetter:l9001#mien:north', state: { pos: 1, firstTry: {}, skipped: [], pending: [] }
    }));
    try {
      show();
      expect(screen.getByRole('link', { current: 'step' }).getAttribute('href')).toBe('/bai-hoc/u0al1');
      expect(screen.getByText(total)).toBeTruthy();
      expect(screen.getByText(resume)).toBeTruthy();
    } finally {
      localStorage.removeItem(key);
      setContentSource(BUNDLED);
    }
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
    const more = await openMore(uiLanguage === 'en');
    expect(within(more).queryByRole('button', { name: uiLanguage === 'vi' ? 'Miền khác nói thế nào?' : 'How do other regions say it?' })).toBeNull();
    fireEvent(more, new Event('cancel', { bubbles: true, cancelable: true }));

    const trigger = stops[2]!;
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: earlyTitle });
    expect(within(dialog).getByRole('link', { name: anyway }).getAttribute('href')).toBe('/bai-hoc/u1l3');
    const xpBefore = { ...progressStore.getState().xpByDay };
    fireEvent.click(within(dialog).getByRole('button', { name: later }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(progressStore.getState().xpByDay).toEqual(xpBefore);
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
    await pickChapter(new RegExp(passed), uiLanguage === 'en');
    const chapter = screen.getByText(passed, { exact: true }).closest('section')!;
    expect(within(chapter).queryByRole('group', { name: /chặng đã xong|stops done/ })).toBeNull();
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
    await pickChapter(new RegExp('^' + unit1.title));
    const chapter = screen.getByRole('region', { name: unit1.title });
    expect(await within(chapter).findByText('Đã nhận bưu thiếp')).toBeTruthy();
    expect(within(chapter).getAllByText('Đã xong')).toHaveLength(lessonIds.length);
    expect(chapter.querySelector('a[href="/kiem-tra/u1"]')).toBeNull();
    expect(chapter.querySelector('[id="current-mission"]')).toBeNull();
  });

  it.each([
    ['vi', /Ôn tập.*2 thẻ đến hạn/, 'Tiến độ', 'Huy hiệu & nhắc học', /Bưu thiếp chương/, 'Tổng kết tuần', /Huy hiệu \(/, 'Mục tiêu & nhắc học', 'Nhắc học mỗi ngày', 'Bật nhắc', /Đang bật/, 'Hôm nay 7/10 phút', /Số lần đóng băng chuỗi đang có: 1/],
    ['en', /Review, 2 cards due/, 'Progress', 'Badges & reminders', /Chapter .* postcard/, 'Weekly summary', /Badges \(/, 'Goal & reminders', 'Daily reminder', 'Turn on reminders', /On ·/, 'Today 7/10 min', /Streak freezes available: 1/]
  ] as const)('giữ các lối ôn, bưu thiếp, tổng kết, huy hiệu và mục tiêu/nhắc học (%s)',
    async (uiLanguage, review, progress, extras, postcard, week, badges, settings, reminder, enable, enabled, goalLabel, freezeLabel) => {
      learnerStore.getState().setPreferences({ uiLanguage });
      progressStore.setState({ freezes: 1 });
      learnerStore.getState().addStudyTime(7 * 60);
      for (const id of ['due-a', 'due-b']) learnerStore.getState().addCard({ itemRef: id, front: id, back: id, source: 'drill' }, new Date(2020, 1, 1));
      complete(lessonIds.slice(0, 1));
      show();

      const reviewLink = screen.getByRole('link', { name: review });
      expect(reviewLink.getAttribute('href')).toBe('/on-tap');
      expect(reviewLink.querySelector('small')?.textContent).toBe('2');
      expect(reviewLink.parentElement?.children).toHaveLength(2);
      expect(document.querySelector('.ct-fine')).toBeNull();
      expect(screen.getByText(postcard)).toBeTruthy();
      expect(document.querySelector('a[href="/kiem-tra/u1"]')).toBeTruthy();
      expect(screen.getByRole('progressbar', { name: goalLabel }).getAttribute('aria-valuenow')).toBe('70');
      const en = uiLanguage === 'en';
      const extrasTrigger = screen.getByRole('button', { name: en ? 'More' : 'Thêm' });
      const more = await openMore(en);
      expect(within(more).getAllByRole('listitem')).toHaveLength(3);
      expect(more.querySelector('a[href="/xung-ho"]')).toBeNull();
      expect(more.querySelector('a[href="/bat-dau"]')).toBeTruthy();
      expect(within(more).getByRole('link', { name: progress }).getAttribute('href')).toBe('/tien-do');
      expect(more.querySelector('.ct-fine')).toBeTruthy();
      fireEvent(more, new Event('cancel', { bubbles: true, cancelable: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(extrasTrigger);

      fireEvent.click(within(await openMore(en)).getByRole('button', { name: extras }));
      const infoDialog = await screen.findByRole('dialog', { name: extras });
      expect(infoDialog.contains(document.activeElement)).toBe(true);
      expect(infoDialog.querySelectorAll('.ct-week li')).toHaveLength(7);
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
    const dialog = await screen.findByRole('dialog', { name: 'Huy hiệu & nhắc học' });
    expect(dialog.querySelector(hash)).toBeTruthy();
    if (hash !== '#ct-week-sum') expect(dialog.querySelector<HTMLDetailsElement>('#ct-goal')?.open).toBe(true);
    fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.getByTestId('location-hash').textContent).toBe('');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Thêm' }));
  });

  it('mở đủ chương, đánh dấu chương xem và về lại bài đang học', async () => {
    show();
    const more = await openMore();
    expect(within(more).queryByRole('button', { name: 'Miền khác nói thế nào?' })).toBeNull();
    fireEvent.click(within(more).getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByText('Chương 1/10'));
    const list = await screen.findByRole('dialog', { name: 'Chương' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(within(list).getByRole('button', { current: true }).textContent).toContain('Nguyên âm');
    expect(within(list).getByRole('button', { current: true }).textContent).toContain('Đang học');
    const consonants = within(list).getAllByRole('listitem')[2];
    fireEvent.click(within(consonants).getByRole('button', { name: /^Phụ âm/ }));
    const consonantMap = screen.getByRole('region', { name: 'Phụ âm' });
    expect(consonantMap.querySelector('.map-cast')?.textContent).toBe('Bà Năm');
    expect(consonantMap.querySelectorAll('[data-lesson]')).toHaveLength(12);
    fireEvent.click(within(consonantMap).getByRole('button', { name: /^Chương 3\/10/ }));
    const reopenedList = await screen.findByRole('dialog', { name: 'Chương' });
    fireEvent.click(within(reopenedList).getByRole('button', { name: /^Chào hỏi/ }));
    expect(screen.queryByRole('link', { current: 'step' })).toBeNull();
    expect(screen.getByRole('heading', { name: /^Chào hỏi/ })).toBeTruthy();
    expect(screen.getByRole('region', { name: /^Chào hỏi/ }).querySelector('.map-cast')?.textContent).toBe('Mai');
    const picker = screen.getByRole('button', { name: /^Chương 8\/10/ });
    fireEvent.click(within(picker).getByText(/^Chào hỏi/));
    const updatedList = await screen.findByRole('dialog', { name: 'Chương' });
    expect(within(updatedList).getByRole('button', { current: true }).textContent).toContain('Chào hỏi');
    expect(within(updatedList).getByRole('button', { name: /^Nguyên âm/ }).textContent).toContain('Đang học');
    fireEvent(updatedList, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(picker);
    fireEvent.click(screen.getByRole('button', { name: 'Về bài đang học' }));
    expect(screen.getByRole('link', { current: 'step' }).getAttribute('href')).toBe('/bai-hoc/u0al1');
    expect(screen.queryByRole('button', { name: 'Về bài đang học' })).toBeNull();
  });

  it.each([
    ['dưới khung nhìn', true, 1],
    ['trong khung nhìn', false, 0]
  ] as const)('chỉ cuộn một lần tới bài đang học khi thẻ %s', async (_, below, calls) => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.matches('#current-mission a') ? (below ? innerHeight + 100 : 100) : 0;
      const height = this.matches('#current-mission a') ? 48 : 0;
      return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      show();
      await Promise.resolve();
      expect(scrollIntoView).toHaveBeenCalledTimes(calls);
      if (calls) {
        expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
        expect((scrollIntoView.mock.instances[0] as HTMLElement)?.id).toBe('current-mission');
      }
    } finally {
      rectSpy.mockRestore();
      if (original) HTMLElement.prototype.scrollIntoView = original;
      else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });
});
