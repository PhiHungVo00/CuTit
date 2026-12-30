import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dayKey, learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { EarnedMoment, finishLesson, finishTestOut } from './EarnedMoment';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
const now = new Date(2026, 11, 15, 0, 2);
function ago(days: number) {
  const d = new Date(now);
  d.setDate(d.getDate() - days);
  return dayKey(d);
}
const lesson = () => finishLesson('u1l1', { total: 4, firstTryCorrect: 4 });
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('mốc 7 ngày có đóng băng; đồng hồ 15 giây đã ghi ngày học trước khi xong bài', () => {
  learnerStore.setState({ activity: { [ago(0)]: 15 } });
  progressStore.setState({ xpByDay: { [ago(1)]: 9, [ago(3)]: 12, [ago(4)]: 4, [ago(5)]: 2, [ago(6)]: 6 }, frozenDays: [ago(2)] });
  const { xp, moment } = lesson();
  expect(xp).toBe(25);
  const { rerender } = render(<EarnedMoment moment={moment} />);
  const scene = screen.getByText('7 ngày liên tiếp').closest('div')!;
  expect(scene.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  expect(scene.hasAttribute('data-milestone')).toBe(true);
  expect(scene.querySelector('button')).toBeNull();
  rerender(<EarnedMoment moment={moment} />);
  expect(screen.getByText('7 ngày liên tiếp').closest('div')).toBe(scene);
  expect(progressStore.getState().xpByDay[ago(0)]).toBe(25);
  expect(lesson().moment).toBeNull();
});

it('lần đầu ngày, hôm qua đã học: vượt unit ghi đúng XP, không mở lại khi làm bài sau đó', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  progressStore.getState().addXp(10, new Date(2026, 11, 14, 23, 59));
  const { xp, moment } = finishTestOut('u1');
  expect(xp).toBe(30);
  render(<EarnedMoment moment={moment} />);
  expect(screen.getByText('2-day streak').closest('div')?.hasAttribute('data-milestone')).toBe(false);
  expect(lesson().moment).toBeNull();
});

it('không phát lại khi đã có XP từ lần đồng bộ, khi tải lại kho, hay khi bài rỗng', async () => {
  expect(finishLesson('u1l1', { total: 0, firstTryCorrect: 0 }).moment).toBeNull();
  progressStore.getState().addXp(1);
  await progressStore.persist.rehydrate();
  expect(lesson().moment).toBeNull();
  expect(finishTestOut('u2').moment).toBeNull();
});

it('đổi tài khoản lúc đang xem không giữ khoảnh khắc của người trước', () => {
  const { moment } = lesson();
  render(<EarnedMoment moment={moment} />);
  expect(screen.getByText('1 ngày liên tiếp')).toBeTruthy();
  act(() => {
    progressStore.getState().resetProgress();
    progressStore.getState().addXp(25);
  });
  expect(screen.queryByText('1 ngày liên tiếp')).toBeNull();
});

it.each(['getItem', 'setItem'] as const)('kho bị chặn (%s): không báo mốc chưa xác nhận, bài vẫn được ghi trong RAM', (method) => {
  vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('storage blocked'); });
  expect(lesson()).toMatchObject({ xp: 25, moment: null });
  expect(progressStore.getState().lessons.u1l1.times).toBe(1);
});

it.each([6, 14, 30, 99, 100, 365])('chỉ dùng cảnh lớn ở tuần trọn hoặc mốc 30, 100, 365: ngày %i', (days) => {
  const xpByDay = Object.fromEntries(Array.from({ length: days - 1 }, (_, n) => [ago(n + 1), 9]));
  progressStore.setState({ xpByDay });
  const { moment } = lesson();
  render(<EarnedMoment moment={moment} />);
  const scene = screen.getByText(`${days} ngày liên tiếp`).closest('div')!;
  expect(scene.hasAttribute('data-milestone')).toBe([14, 30, 100, 365].includes(days));
});

it('kho lưu đã có XP hôm nay ở thẻ khác: không ăn mừng dựa vào bộ nhớ cũ', () => {
  const key = progressStore.persist.getOptions().name!;
  const stored = JSON.parse(localStorage.getItem(key)!);
  stored.state.xpByDay[ago(0)] = 7;
  localStorage.setItem(key, JSON.stringify(stored));
  expect(lesson().moment).toBeNull();
});

it('bài trước bị ghi đè bởi trạng thái mới: không dùng lại kết quả cũ', () => {
  const { moment } = lesson();
  render(<EarnedMoment moment={moment} />);
  expect(screen.getByText('1 ngày liên tiếp')).toBeTruthy();
  vi.setSystemTime(new Date(now.getTime() + 2000));
  act(() => { lesson(); });
  expect(screen.queryByText('1 ngày liên tiếp')).toBeNull();
});

it('chỉ thưởng một lần khi vượt cùng chủ đề; bài thực học, dấu cũ và XP không bị ghi đè', () => {
  expect(finishTestOut('u1').xp).toBe(30);
  const passed = progressStore.getState().testedOut.u1;
  vi.setSystemTime(new Date(now.getTime() + 86_400_000));
  expect(finishTestOut('u1')).toEqual({ xp: 0, moment: null });
  expect(progressStore.getState().testedOut.u1).toBe(passed);
  expect(progressStore.getState().lessons).toEqual({});
  expect(progressStore.getState().xpByDay).toEqual({ [ago(0)]: 30 });
  expect(finishTestOut('u2').xp).toBe(30);
});
