import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BUNDLED, setContentSource, type ToneId } from '@vietlearning/content';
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

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  playText.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
});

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
  expect(within(screen.getByRole('status')).getByText('ba')).toHaveProperty('lang', 'vi');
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
  expect(playText).toHaveBeenCalledWith('ba', 'north', { signal: expect.any(AbortSignal) });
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

it.each([
  ['vi', 'Nghe mẫu', 'Âm thanh chưa sẵn sàng. Thử lại.', /Không nghe được lúc này/],
  ['en', 'Play sample', 'Audio unavailable. Try again.', /Can.t listen/]
] as const)('báo lỗi phát mẫu, cho thử lại và để dành (%s)', async (uiLanguage, sample, message, skip) => {
  learnerStore.getState().setPreferences({ uiLanguage });
  playText.mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const onSkip = vi.fn();
  const onDone = vi.fn();
  render(<ExerciseView item={item} onDone={onDone} onSkip={onSkip} />);
  const listen = await screen.findByRole('button', { name: sample });
  expect(screen.queryByText(message)).toBeNull();
  fireEvent.click(listen);
  expect(await screen.findByRole('status')).toHaveProperty('textContent', message);
  fireEvent.click(listen);
  expect(screen.queryByText(message)).toBeNull();
  fireEvent.click(listen);
  expect(await screen.findByText(message)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: skip }));
  expect(onSkip).toHaveBeenCalledOnce();
  expect(onDone).not.toHaveBeenCalled();
});

it.each([
  { language: 'vi', expected: 'c', selected: 'k', rime: 'a', tone: 'thanh ngang', hint: true },
  { language: 'vi', expected: 'q', selected: 'c', rime: 'o', tone: 'thanh ngang', hint: true },
  { language: 'en', expected: 'gh', selected: 'g', rime: 'a', tone: 'falling tone', hint: true },
  { language: 'vi', expected: 'ngh', selected: 'ng', rime: 'o', tone: 'thanh huyền', hint: true },
  { language: 'en', expected: 'ngh', selected: 'b', rime: 'a', tone: 'level tone', hint: false },
] as const)('luật chính tả cho $selected thay cho $expected ($language)', async ({ language, expected, selected, rime, tone, hint }) => {
  const letters = BUNDLED.letters.map((letter) => letter.glyph === expected
    ? { ...letter, spellingNote: 'Luật của âm đầu đúng.', spellingNoteEn: 'Rule for the correct initial.' }
    : letter);
  const correctOnset = letters.find((letter) => letter.glyph === expected)!;
  const chosenOnset = letters.find((letter) => letter.glyph === selected)!;
  const target = { onset: correctOnset.id, rime: 'l1', tone: 'ngang' as ToneId };
  const text = `${expected}a`;
  setContentSource({ ...BUNDLED, letters, syllables: [{ ...target, id: 'y900', text, reviewed: true }] });
  learnerStore.getState().setPreferences({ uiLanguage: language });
  render(<ExerciseView item={{ ...item, key: 'assemble:y900', text, target, pieces: { ...item.pieces, onsets: [correctOnset.id, chosenOnset.id] } }} onDone={vi.fn()} />);
  const check = await screen.findByRole('button', { name: language === 'vi' ? 'Kiểm tra' : 'Check' });
  fireEvent.click(screen.getByRole('radio', { name: selected }));
  fireEvent.click(screen.getByRole('radio', { name: rime }));
  fireEvent.click(screen.getByRole('radio', { name: tone }));
  fireEvent.click(check);
  const note = language === 'vi' ? correctOnset.spellingNote! : correctOnset.spellingNoteEn!;
  if (hint) expect(await within(screen.getByRole('status')).findByText(note)).toHaveProperty('lang', language);
  else expect(within(screen.getByRole('status')).queryByText(note)).toBeNull();
});

it('bài ghép tiếng hiện nút bỏ qua dưới nút Kiểm tra và ẩn sau khi kiểm tra', async () => {
  const onSkip = vi.fn();
  render(<ExerciseView item={item} onDone={vi.fn()} onSkip={onSkip} />);
  const check = await screen.findByRole('button', { name: 'Kiểm tra' });
  const skip = screen.getByRole('button', { name: /Không nghe được lúc này/ });
  expect(check.compareDocumentPosition(skip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(skip);
  expect(onSkip).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('radio', { name: 'b' }));
  fireEvent.click(screen.getByRole('radio', { name: 'a' }));
  fireEvent.click(screen.getByRole('radio', { name: 'thanh ngang' }));
  fireEvent.click(check);
  expect(screen.queryByRole('button', { name: /Không nghe được lúc này/ })).toBeNull();
});

it('bài có ảnh vẫn hiện nút bỏ qua vì app không hiện ảnh', async () => {
  const onSkip = vi.fn();
  render(<ExerciseView item={{ ...item, image: 'img-ba' }} onDone={vi.fn()} onSkip={onSkip} />);
  fireEvent.click(await screen.findByRole('button', { name: /Không nghe được lúc này/ }));
  expect(onSkip).toHaveBeenCalledTimes(1);
});

it('không truyền onSkip thì không hiện nút bỏ qua', async () => {
  render(<ExerciseView item={item} onDone={vi.fn()} />);
  await screen.findByRole('button', { name: 'Kiểm tra' });
  expect(screen.queryByRole('button', { name: /Không nghe được lúc này/ })).toBeNull();
});
