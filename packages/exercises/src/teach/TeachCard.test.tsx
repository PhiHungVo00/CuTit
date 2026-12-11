import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { ExerciseView } from '../ExerciseView';
import type { ExerciseItem } from '../types';

const { playText, mediaUrl } = vi.hoisted(() => ({ playText: vi.fn(), mediaUrl: vi.fn() }));
vi.mock('../audio/coursePlayer', () => ({ playText }));
vi.mock('../media/mediaPacks', async (original) => ({ ...await original<object>(), mediaUrl }));

const item: ExerciseItem = { kind: 'teach', key: 'teach:s1', text: 'bò', sound: 'bò', meaning: 'cow', note: 'B + o', image: 'm1', voice: 'north' };

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'en', dialect: 'south' }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('hiện hình và nhãn tiếng Anh, đọc chữ theo giọng chỉ định rồi hoàn tất thẻ', async () => {
  mediaUrl.mockReturnValue('https://example.test/cow.svg');
  const onDone = vi.fn();
  render(<ExerciseView item={item} onDone={onDone} />);
  expect(await screen.findByRole('img', { name: 'A cow' })).toBeTruthy();
  expect(screen.getByText('B + o')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(playText).toHaveBeenCalledWith('bò', 'north');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(onDone).toHaveBeenCalledWith({ key: item.key, correct: true, skipped: false, quality: 5, answer: 'bò' });
});

it('thiếu tranh vẫn hiện chữ, nghĩa và nút nghe', () => {
  render(<ExerciseView item={{ ...item, voice: undefined }} onDone={vi.fn()} />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByRole('heading', { name: 'bò' })).toBeTruthy();
  expect(screen.getByText('cow')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(playText).toHaveBeenCalledWith('bò', 'south');
});
