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

it('bố cục một khu chung: ẩn 3 tiêu đề hàng, hiện ô tiếng ghép cỡ lớn, công thức, chú thích vi/en', async () => {
  const canItem: ExerciseItem = {
    kind: 'assemble', key: 'assemble:test-can', prompt: 'Ghép thành tiếng', text: 'cấn', voice: 'north',
    target: { onset: 'l14', rime: 'r3', tone: 'sac' },
    pieces: { onsets: ['l39', 'l14', 'l34'], rimes: ['r3', 'l6', 'r1'], tones: ['nga', 'ngang', 'sac'] },
  };
  const { rerender } = render(<ExerciseView item={canItem} onDone={vi.fn()} />);
  const preview = await screen.findByRole('group', { name: 'Mảnh đã chọn' });
  expect(preview.textContent).toContain('—');
  expect(document.querySelectorAll('.tray-label')).toHaveLength(0);
  expect(screen.getByText('Chữ')).toBeTruthy();
  expect(screen.getByText('Dấu thanh')).toBeTruthy();

  // Chọn từng phần: kiểm tra ghép dần + công thức + nhãn nút dấu
  fireEvent.click(screen.getByRole('radio', { name: 'c' }));
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('c');

  fireEvent.click(screen.getByRole('radio', { name: 'ân' }));
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('cân');

  const sac = screen.getByRole('radio', { name: 'thanh sắc' });
  expect(sac.textContent).toContain('\u25CC\u0301');
  expect(sac.textContent).toContain('sắc');
  expect(sac.textContent).not.toContain('thanh sắc');
  fireEvent.click(sac);

  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('cấn'.normalize('NFC'));
  expect(preview.textContent).toContain('c');
  expect(preview.textContent).toContain('ân');
  expect(preview.textContent).toContain('\u25CC\u0301');

  // Kiểm tra giữ đủ 3 radiogroup với aria-label cũ
  expect(screen.getByRole('radiogroup', { name: 'Âm đầu' })).toBeTruthy();
  expect(screen.getByRole('radiogroup', { name: 'Vần' })).toBeTruthy();
  expect(screen.getByRole('radiogroup', { name: 'Dấu thanh' })).toBeTruthy();

  // Chuyển sang tiếng Anh
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  rerender(<ExerciseView item={canItem} onDone={vi.fn()} />);
  expect(screen.getByText('Letters')).toBeTruthy();
  expect(screen.getByText('Tone marks')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'rising tone' })).toBeTruthy();
});

it('chọn mảnh khác cùng loại thì thay mảnh cũ và cập nhật tiếng ghép', async () => {
  const replaceItem: ExerciseItem = {
    kind: 'assemble', key: 'assemble:test-replace', prompt: 'Ghép thành tiếng', text: 'quà', voice: 'north',
    target: { onset: 'l40', rime: 'l1', tone: 'huyen' },
    pieces: { onsets: ['', 'l14', 'l40'], rimes: ['l1', 'l3'], tones: ['ngang', 'huyen', 'hoi'] },
  };
  render(<ExerciseView item={replaceItem} onDone={vi.fn()} />);
  const preview = await screen.findByRole('group', { name: 'Mảnh đã chọn' });
  const cBtn = screen.getByRole('radio', { name: 'c' });
  const quBtn = screen.getByRole('radio', { name: 'qu' });
  const emptyBtn = screen.getByRole('radio', { name: 'Không có âm đầu' });
  const aBtn = screen.getByRole('radio', { name: 'a' });
  const oBtn = screen.getByRole('radio', { name: 'o' });
  const hoiBtn = screen.getByRole('radio', { name: 'thanh hỏi' });
  const huyenBtn = screen.getByRole('radio', { name: 'thanh huyền' });

  fireEvent.click(cBtn);
  fireEvent.click(oBtn);
  fireEvent.click(hoiBtn);
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('cỏ');

  // Thay âm đầu c -> qu, vần o -> a, dấu hỏi -> huyền
  fireEvent.click(quBtn);
  expect(cBtn.getAttribute('aria-checked')).toBe('false');
  expect(quBtn.getAttribute('aria-checked')).toBe('true');
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('quỏ');

  fireEvent.click(aBtn);
  expect(oBtn.getAttribute('aria-checked')).toBe('false');
  expect(aBtn.getAttribute('aria-checked')).toBe('true');
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('quả');

  fireEvent.click(huyenBtn);
  expect(hoiBtn.getAttribute('aria-checked')).toBe('false');
  expect(huyenBtn.getAttribute('aria-checked')).toBe('true');
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('quà');

  // Thay âm đầu qu -> rỗng ∅
  fireEvent.click(emptyBtn);
  expect(quBtn.getAttribute('aria-checked')).toBe('false');
  expect(emptyBtn.getAttribute('aria-checked')).toBe('true');
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('à');
  expect(preview.textContent).toContain('∅');

  // Đổi lại qu rồi kiểm tra đúng
  fireEvent.click(quBtn);
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra' }));
  expect(screen.getByRole('status').textContent).toContain('Đúng rồi!');
});

it('hỗ trợ số mảnh khác 3 (kể cả âm đầu trống và đủ 6 thanh)', async () => {
  const manyItem: ExerciseItem = {
    kind: 'assemble', key: 'assemble:test-many', prompt: 'Ghép thành tiếng', text: 'gì', voice: 'north',
    target: { onset: 'l35', rime: 'l8', tone: 'huyen' },
    pieces: {
      onsets: ['', 'l19', 'l35', 'l40', 'l2'],
      rimes: ['l8', 'l1'],
      tones: ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'],
    },
  };
  render(<ExerciseView item={manyItem} onDone={vi.fn()} />);
  const preview = await screen.findByRole('group', { name: 'Mảnh đã chọn' });
  expect(within(screen.getByRole('radiogroup', { name: 'Âm đầu' })).getAllByRole('radio')).toHaveLength(5);
  expect(within(screen.getByRole('radiogroup', { name: 'Vần' })).getAllByRole('radio')).toHaveLength(2);
  expect(within(screen.getByRole('radiogroup', { name: 'Dấu thanh' })).getAllByRole('radio')).toHaveLength(6);

  fireEvent.click(screen.getByRole('radio', { name: 'gi' }));
  fireEvent.click(screen.getByRole('radio', { name: 'i' }));
  fireEvent.click(screen.getByRole('radio', { name: 'thanh huyền' }));
  expect(preview.querySelector('[lang="vi"]')?.textContent).toBe('gì');
});
