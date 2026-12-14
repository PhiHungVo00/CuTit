import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { ExerciseView } from '../ExerciseView';
import type { ExerciseItem } from '../types';

const { playText } = vi.hoisted(() => ({ playText: vi.fn() }));
vi.mock('../audio/coursePlayer', () => ({ playText }));

const item: ExerciseItem = {
  kind: 'assemble', key: 'assemble:s2', prompt: 'Ghép thành tiếng', text: 'ba', voice: 'north',
  target: { onset: 'l2', rime: 'l1', tone: 'ngang' },
  pieces: { onsets: ['', 'l2'], rimes: ['l1', 'l3'], tones: ['ngang', 'huyen'] }
};

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(cleanup);

it.each([true, false])('chấm đủ 3 mảnh và hiện chữ đúng, kết quả %s', async (correct) => {
  const onDone = vi.fn();
  render(<ExerciseView item={item} retryAtEnd onDone={onDone} />);
  const check = await screen.findByRole('button', { name: 'Kiểm tra' });
  expect(check).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('radio', { name: 'b' }));
  fireEvent.click(screen.getByRole('radio', { name: correct ? 'a' : 'o' }));
  fireEvent.click(screen.getByRole('radio', { name: 'thanh ngang' }));
  fireEvent.click(check);
  expect(screen.getByRole('status').textContent).toContain('ba');
  if (!correct) expect(screen.getByRole('status').textContent).toContain('b + a + thanh ngang');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tiếp →' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp →' }));
  expect(onDone).toHaveBeenCalledWith({ key: item.key, correct, skipped: false, quality: correct ? 5 : 1, answer: 'ba' });
});

it('có thể nghe tiếng cần ghép trước khi xem đáp án viết', async () => {
  render(<ExerciseView item={item} onDone={vi.fn()} />);
  const listen = await screen.findByRole('button', { name: 'Nghe mẫu' });
  expect(screen.queryByText('ba')).toBeNull();
  fireEvent.click(listen);
  expect(playText).toHaveBeenCalledWith('ba', 'north');
});

it('phím mũi tên đổi mảnh và chuyển tiêu điểm trong cùng hàng', async () => {
  render(<ExerciseView item={item} onDone={vi.fn()} />);
  const onset = within(await screen.findByRole('radiogroup', { name: 'Âm đầu' }));
  const first = onset.getByRole('radio', { name: 'Không có âm đầu' });
  const second = onset.getByRole('radio', { name: 'b' });
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(second);
  expect(second.getAttribute('aria-checked')).toBe('true');
  expect(first.textContent).toBe('∅');
});
