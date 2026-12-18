import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventBus } from '@vietlearning/shared';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { setLessonMinBuilds, setRuntimeAppBuild, setTestOutMinBuilds } from '@vietlearning/content';
import { PathHome } from './PathHome';
import { LessonScreen } from './LessonScreen';
import { TestOutScreen } from './TestOutScreen';

const runner = vi.hoisted(() => vi.fn(() => null));
vi.mock('../session/SessionRunner', () => ({ SessionRunner: runner }));
vi.mock('../session/useSessionPacks', () => ({ useSessionPacks: vi.fn() }));
vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('../motivation/reminders', () => ({ syncReminders: vi.fn(async () => undefined), startGoalWatch: vi.fn() }));

const MSG = 'Update the app to study this part';

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  progressStore.getState().resetProgress();
  runner.mockClear();
});
afterEach(() => {
  cleanup();
  setRuntimeAppBuild(0);
  setLessonMinBuilds({});
  setTestOutMinBuilds({});
});

describe('cổng bản app cho bài và bộ kiểm tra', () => {
  it('LessonScreen: bài thường có minAppBuild > build ⇒ dòng cập nhật, không dựng SessionRunner', () => {
    setRuntimeAppBuild(5);
    setLessonMinBuilds({ u1l2: 9 });
    render(
      <MemoryRouter initialEntries={['/bai-hoc/u1l2']}>
        <Routes><Route path="/bai-hoc/:lessonId" element={<LessonScreen />} /></Routes>
      </MemoryRouter>
    );
    expect(screen.getByText(MSG)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to path' })).toBeTruthy();
    expect(runner).not.toHaveBeenCalled();
  });

  it('LessonScreen: bài hỗ trợ vẫn dựng SessionRunner', () => {
    setRuntimeAppBuild(5);
    setLessonMinBuilds({ u1l2: 9 });
    render(
      <MemoryRouter initialEntries={['/bai-hoc/u1l1']}>
        <Routes><Route path="/bai-hoc/:lessonId" element={<LessonScreen />} /></Routes>
      </MemoryRouter>
    );
    expect(runner).toHaveBeenCalled();
  });

  it('TestOutScreen: bộ kiểm tra cần build mới ⇒ dòng cập nhật, không dựng SessionRunner; PathHome ẩn nút kiểm tra', () => {
    setRuntimeAppBuild(5);
    setTestOutMinBuilds({ u1: 9 });
    render(
      <MemoryRouter initialEntries={['/kiem-tra/u1']}>
        <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
      </MemoryRouter>
    );
    expect(screen.getByText(MSG)).toBeTruthy();
    expect(runner).not.toHaveBeenCalled();
    cleanup();
    render(<MemoryRouter><PathHome /></MemoryRouter>);
    for (const details of document.querySelectorAll<HTMLDetailsElement>('details.ct-unit')) {
      details.open = true;
      fireEvent(details, new Event('toggle'));
    }
    expect(document.querySelector('a[href="/kiem-tra/u1"]')).toBeNull();
    expect(document.querySelector('a[href="/kiem-tra/u2"]')).not.toBeNull();
  });

  it('PathHome: có bài bị ẩn thì hiện dòng cập nhật; phát content:updated thì vẽ lại', () => {
    render(<MemoryRouter><PathHome /></MemoryRouter>);
    expect(screen.queryByText(MSG)).toBeNull();
    setRuntimeAppBuild(5);
    setLessonMinBuilds({ u1l2: 9 });
    act(() => EventBus.getInstance().emit('content:updated', undefined));
    expect(screen.getByText(MSG)).toBeTruthy();
    expect(document.querySelector('a[href="/bai-hoc/u1l2"]')).toBeNull();
  });
});
