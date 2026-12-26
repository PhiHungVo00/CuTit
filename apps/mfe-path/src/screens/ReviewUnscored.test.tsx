import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getCourse } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { ReviewScreen } from './ReviewScreen';

const sfx = vi.hoisted(() => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('@vietlearning/shared/audio', () => sfx);
vi.mock('@vietlearning/exercises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vietlearning/exercises')>()),
  prefetchPack: vi.fn(async () => undefined)
}));
vi.mock('../session/SessionRunner', () => ({
  SessionRunner: ({ onFinish }: { onFinish(o: unknown): void }) => (
    <button type="button" onClick={() => onFinish({ total: 0, firstTryCorrect: 0, accuracy: 0, mistakes: [], skipped: 1, pending: 0, pendingSpeak: 0, weakTones: [] })}>
      xong
    </button>
  )
}));
afterEach(cleanup);

it('ôn lỗi mà mọi câu đều bị bỏ qua: không báo xong, không ăn mừng', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const word = getCourse().units.flatMap((u) => u.lessons).flatMap((l) => l.exercises).find((e) => e.type === 'listen')!;
  progressStore.getState().recordMistake(`listen:${(word as { word: string }).word}`);
  render(<MemoryRouter><ReviewScreen /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: /^Làm lại 1 câu/ }));
  fireEvent.click(screen.getByRole('button', { name: 'xong' }));
  expect(screen.getByRole('status').textContent).toContain('Chưa có câu nào được chấm');
  expect(screen.queryByText(/Xong phần luyện tập/)).toBeNull();
  expect(sfx.playSfx).not.toHaveBeenCalledWith('hoan-thanh');
});
