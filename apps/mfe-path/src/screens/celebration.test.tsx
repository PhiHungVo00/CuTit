import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { prefetchMediaPack, prefetchPack } from '@vietlearning/exercises';
import { getCourse } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { LessonScreen } from './LessonScreen';
import { TestOutScreen } from './TestOutScreen';
import { questionCount } from '../path/visibility';

const sfx = vi.hoisted(() => ({ playSfx: vi.fn(), haptic: vi.fn() }));
const outcome = vi.hoisted(() => ({ value: { total: 4, firstTryCorrect: 4, accuracy: 1, mistakes: [] as string[], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] as string[] } }));
vi.mock('@vietlearning/shared/audio', () => sfx);
vi.mock('@vietlearning/exercises', () => ({
  prefetchPack: vi.fn(async () => undefined),
  prefetchMediaPack: vi.fn(async () => undefined),
}));
vi.mock('../motivation/reminders', () => ({ syncReminders: vi.fn(async () => undefined), startGoalWatch: vi.fn() }));
// phiên giả: bấm “xong” là kết thúc ngay với kết quả cho trước
vi.mock('../session/SessionRunner', () => ({
  SessionRunner: ({ onFinish, toneVoice }: { onFinish(o: unknown): void; toneVoice?: string }) => (
    <button type="button" data-tone-voice={toneVoice} onClick={() => onFinish(outcome.value)}>
      xong
    </button>
  )
}));

beforeEach(() => {
  vi.useFakeTimers();
  sfx.playSfx.mockClear();
  sfx.haptic.mockClear();
  outcome.value = { total: 4, firstTryCorrect: 4, accuracy: 1, mistakes: [], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] };
  delete document.documentElement.dataset.reducedMotion;
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderLesson = (id = 'u1l1') =>
  render(
    <MemoryRouter initialEntries={[`/bai-hoc/${id}`]}>
      <Routes>
        <Route path="/bai-hoc/:lessonId" element={<LessonScreen />} />
      </Routes>
    </MemoryRouter>
  );

it.each([
  ['u0a', 'u0al1', 'central'], ['u0c', 'u0cl2', 'south'], ['u0a', 'u0al1', 'north'],
] as const)('bài Nhập môn %s (%s) dùng gói và giọng thanh điệu %s', (unit, lesson, dialect) => {
  vi.mocked(prefetchPack).mockClear();
  vi.mocked(prefetchMediaPack).mockClear();
  learnerStore.getState().setPreferences({ dialect });
  renderLesson(lesson);
  expect(prefetchPack).toHaveBeenCalledExactlyOnceWith(unit, dialect);
  expect(prefetchMediaPack).toHaveBeenCalledExactlyOnceWith(unit);
  expect(screen.getByRole('button', { name: 'xong' }).getAttribute('data-tone-voice')).toBe(dialect);
});

describe('ăn mừng cuối bài', () => {
  it('xong bài => âm hoàn thành + rung + Cu Tít ăn mừng; ngày đầu lên chuỗi => thêm âm chuỗi ngày', () => {
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(sfx.playSfx).toHaveBeenCalledWith('hoan-thanh');
    expect(sfx.haptic).toHaveBeenCalledWith('thanh-cong');
    expect(screen.getByRole('status').querySelector('img')?.getAttribute('alt')).toMatch(/ăn mừng/);
    act(() => void vi.advanceTimersByTime(1500));
    expect(sfx.playSfx).toHaveBeenCalledWith('chuoi-ngay');
  });

  it('bài thứ hai cùng ngày không lên chuỗi => không có âm chuỗi ngày', () => {
    progressStore.getState().completeLesson('u1l1', { total: 4, firstTryCorrect: 4 });
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    act(() => void vi.advanceTimersByTime(1500));
    expect(sfx.playSfx).toHaveBeenCalledWith('hoan-thanh');
    expect(sfx.playSfx).not.toHaveBeenCalledWith('chuoi-ngay');
  });

  it('kiểm tra đủ đề và đạt => âm hoàn thành + Cu Tít ăn mừng', () => {
    const total = questionCount(getCourse().units.find((unit) => unit.id === 'u1')!.testOut);
    outcome.value = { ...outcome.value, total, firstTryCorrect: total };
    render(
      <MemoryRouter initialEntries={['/kiem-tra/u1']}>
        <Routes>
          <Route path="/kiem-tra/:unitId" element={<TestOutScreen />} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu|Làm bài/ }));
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(sfx.playSfx).toHaveBeenCalledWith('hoan-thanh');
    expect(screen.getByRole('status').querySelector('img')?.getAttribute('alt')).toMatch(/ăn mừng/);
  });
});

describe('màn xong bài (P1-2)', () => {
  it('về lộ trình khi mọi chương đã vượt, không gợi ý bài bỏ qua là bài tiếp theo', () => {
    const at = '2026-11-17T10:00:00.000Z';
    progressStore.setState({ testedOut: { u1: at, u2: at, u3: at } });
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.queryByRole('link', { name: /^Học tiếp/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Về lộ trình' }).getAttribute('href')).toBe('/');
  });

  it('tiêu đề không có hai dấu “!” liền nhau', () => {
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toMatch(/!”?!/);
  });

  it('hiện ngay số XP đã ghi, đồng nhất với số cho trình đọc màn hình', () => {
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    const live = screen.getByTestId('xp-final').getAttribute('aria-label');
    expect(live).toMatch(/^\+\d+ XP$/);
    expect(`+${screen.getByTestId('xp-count').textContent} XP`).toBe(live);
    act(() => void vi.advanceTimersByTime(800));
    expect(`+${screen.getByTestId('xp-count').textContent} XP`).toBe(live);
  });

  it('có ≥ 1 câu đúng ngay lần đầu => hiện dòng độ chính xác', () => {
    outcome.value = { total: 4, firstTryCorrect: 2, accuracy: 0.5, mistakes: ['a', 'b'], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.getByText('Đúng ngay lần đầu: 50%')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Ôn ngay' })).toBeNull();
  });

  it('0 câu đúng lần đầu => không hiện 0%, thay bằng lời mời ôn lại kèm nút tới Ôn tập', () => {
    outcome.value = { total: 4, firstTryCorrect: 0, accuracy: 0, mistakes: ['a', 'b', 'c', 'd'], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.queryByText(/Đúng ngay lần đầu/)).toBeNull();
    expect(screen.getByText('Ôn lại 4 câu để nhớ lâu')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Ôn ngay' });
    expect(link.getAttribute('href')).toBe('/on-tap');
  });
});

describe('cảnh mở và khép bài', () => {
  it('bắt đầu ngay; đổi từ cảnh chào sang ăn mừng dù chưa xem hết hoạt cảnh', () => {
    const { container } = renderLesson();
    const hello = container.querySelector('header .ct-scene');
    expect(hello?.querySelector('img')?.src).toContain('cutit-chao');
    expect(hello?.querySelector('img')?.alt).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(hello?.isConnected).toBe(false);
    expect(screen.getByRole('status').querySelector('.ct-scene img')?.getAttribute('src')).toContain('cutit-an-mung');
    expect(screen.getByRole('link', { name: /Về lộ trình/ })).toBeTruthy();
    expect(sfx.playSfx.mock.calls.filter(([sound]) => sound === 'hoan-thanh')).toHaveLength(1);
  });

  it('mời luyện lại thay vì tung sao khi chưa đúng câu nào', () => {
    outcome.value = { total: 2, firstTryCorrect: 0, accuracy: 0, mistakes: ['a'], skipped: 1, pending: 0, pendingSpeak: 0, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.getByRole('status').querySelector('.ct-scene img')?.getAttribute('src')).toContain('cutit-dong-vien');
    expect(screen.getByRole('link', { name: 'Ôn ngay' })).toBeTruthy();
  });
});

describe('còn câu nghe để dành', () => {
  it('không ghi bài xong, không cộng XP, không ăn mừng; bấm làm nốt thì mở lại phiên', () => {
    outcome.value = { total: 3, firstTryCorrect: 3, accuracy: 1, mistakes: [], skipped: 0, pending: 2, pendingSpeak: 0, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Còn 2 câu nghe chưa làm' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('chưa tính là xong');
    expect(progressStore.getState().lessons).toEqual({});
    expect(sfx.playSfx).not.toHaveBeenCalledWith('hoan-thanh');
    expect(screen.getByRole('link', { name: 'Để sau' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Mở Cài đặt học' }).getAttribute('href')).toBe('/cai-dat/hoc');
    fireEvent.click(screen.getByRole('button', { name: 'Làm nốt ngay' }));
    outcome.value = { total: 5, firstTryCorrect: 5, accuracy: 1, mistakes: [], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] };
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(Object.keys(progressStore.getState().lessons)).toEqual(['u1l1']);
    expect(sfx.playSfx).toHaveBeenCalledWith('hoan-thanh');
  });

  it('để dành cả câu nghe và câu nói thì nói rõ cả hai', () => {
    outcome.value = { total: 3, firstTryCorrect: 3, accuracy: 1, mistakes: [], skipped: 0, pending: 2, pendingSpeak: 1, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Còn 2 câu nghe và nói chưa làm' })).toBeTruthy();
  });
});

describe('mọi câu chấm điểm đều bị bỏ qua (tắt Bài nghe/Bài nói)', () => {
  it('không ghi bài xong, không ăn mừng; nhắc bật lại trong Cài đặt', () => {
    outcome.value = { total: 0, firstTryCorrect: 0, accuracy: 0, mistakes: [], skipped: 5, pending: 0, pendingSpeak: 0, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Bài này chưa tính là xong' })).toBeTruthy();
    expect(screen.queryByTestId('xp-final')).toBeNull();
    expect(progressStore.getState().lessons).toEqual({});
    expect(sfx.playSfx).not.toHaveBeenCalledWith('hoan-thanh');
    expect(screen.getByRole('link', { name: 'Mở Cài đặt học' }).getAttribute('href')).toBe('/cai-dat/hoc');
    expect(screen.getByRole('link', { name: 'Về lộ trình' }).getAttribute('href')).toBe('/');
  });

  it('bài chỉ có thẻ dạy / tô chữ (không có câu nào để bỏ) vẫn tính là xong', () => {
    outcome.value = { total: 0, firstTryCorrect: 0, accuracy: 0, mistakes: [], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] };
    renderLesson();
    fireEvent.click(screen.getByRole('button', { name: 'xong' }));
    expect(Object.keys(progressStore.getState().lessons)).toEqual(['u1l1']);
  });
});
