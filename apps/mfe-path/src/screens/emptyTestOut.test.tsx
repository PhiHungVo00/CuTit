import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BUNDLED, setContentSource, setRuntimeAppBuild, setTestOutMinBuilds } from '@vietlearning/content';
import { prefetchMediaPack, prefetchPack } from '@vietlearning/exercises';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { PathHome } from './PathHome';
import { TestOutScreen } from './TestOutScreen';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('@vietlearning/exercises', () => ({ prefetchMediaPack: vi.fn(), prefetchPack: vi.fn() }));
vi.mock('../motivation/reminders', () => ({ syncReminders: vi.fn(async () => undefined), startGoalWatch: vi.fn() }));

afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
  setRuntimeAppBuild(0);
  setTestOutMinBuilds({});
  learnerStore.getState().reset();
  progressStore.getState().resetProgress();
  vi.clearAllMocks();
});

function setup(teachingOnly = false) {
  const copy = structuredClone(BUNDLED);
  for (const unit of copy.course.units) {
    if (unit.id === 'u0a' || unit.id === 'u2') {
      unit.testOut = teachingOnly ? [{ type: 'teach', target: { kind: 'letter', id: 'l1' } }] : [];
    }
  }
  setContentSource(copy);
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
}

it.each([false, true])('ẩn bộ không có câu hỏi ở chương chính và chương khác (chỉ có thẻ học: %s)', async (teachingOnly) => {
  setup(teachingOnly);
  const { container } = render(<MemoryRouter><PathHome /></MemoryRouter>);
  expect(container.querySelector('a[href="/kiem-tra/u0a"]')).toBeNull();
  expect(container.querySelector('a[href="/bai-hoc/u0al1"]')).not.toBeNull();
  const trigger = screen.getByRole('button', { name: /^Chương \d/ });
  await act(async () => {
    fireEvent.click(trigger);
    await import('./PathInfo');
  });
  const units = BUNDLED.course.units;
  fireEvent.click(await screen.findByRole('button', { name: new RegExp('^' + units.find((u) => u.id === 'u2')!.title) }));
  expect(container.querySelector('[data-lesson="u2l1"]')).not.toBeNull();
  expect(container.querySelector('a[href="/kiem-tra/u2"]')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: new RegExp('^' + units.find((u) => u.id === 'u1')!.title) }));
  expect(container.querySelector('a[href="/kiem-tra/u1"]')).not.toBeNull();
});

it.each([false, true])('không mở phiên 0 câu và không tải tài nguyên khi vào thẳng (chỉ có thẻ học: %s)', (teachingOnly) => {
  setup(teachingOnly);
  render(<MemoryRouter initialEntries={['/kiem-tra/u0a']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  expect(screen.queryByRole('button', { name: 'Bắt đầu kiểm tra' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Về lộ trình' }).getAttribute('href')).toBe('/');
  expect(prefetchPack).not.toHaveBeenCalled();
  expect(prefetchMediaPack).not.toHaveBeenCalled();
});

it('đề có câu nhưng yêu cầu bản mới: vẫn hướng dẫn cập nhật, không tải gói', () => {
  setup();
  setRuntimeAppBuild(1);
  setTestOutMinBuilds({ u1: 2 });
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  render(<MemoryRouter initialEntries={['/kiem-tra/u1']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  expect(screen.getByText('Update the app to study this part')).toBeTruthy();
  expect(prefetchPack).not.toHaveBeenCalled();
  expect(prefetchMediaPack).not.toHaveBeenCalled();
});
