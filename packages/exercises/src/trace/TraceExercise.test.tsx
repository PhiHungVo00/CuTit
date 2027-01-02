import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { buildItem, parseRefKey, refKey } from '../build';
import { ExerciseView } from '../ExerciseView';
import type { ExerciseItem } from '../types';
import TraceExercise from './TraceExercise';

type TraceItem = Extract<ExerciseItem, { kind: 'trace' }>;

// Nét giả cố định để test không phụ thuộc dáng chữ: khung rộng 900 đơn vị (nét dài 760 + đệm) = 900px giả lập.
vi.mock('./strokes.json', async (load) => ({
  default: {
    ...(await load<{ default: Record<string, unknown> }>()).default,
    a: { width: 900, strokes: ['M 100 100 L 860 100', 'M 100 200 L 360 200'] }
  }
}));

const itemA: TraceItem = { kind: 'trace', key: 'trace:a', prompt: 'Tô theo nét', glyph: 'a' };

function pointerEvent(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', clientX: number, clientY: number, pointerId = 1) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 });
  Object.defineProperty(ev, 'pointerId', { value: pointerId });
  Object.defineProperty(ev, 'pointerType', { value: 'touch' });
  return ev;
}

function drag(el: Element, from: [number, number], to: [number, number]) {
  fireEvent(el, pointerEvent('pointerdown', from[0], from[1]));
  fireEvent(el, pointerEvent('pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2));
  fireEvent(el, pointerEvent('pointerup', to[0], to[1]));
}

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 900, height: 900, right: 900, bottom: 900, x: 0, y: 0, toJSON: () => ({})
  });
});

afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('tô nét mẫu của chữ cái lưu trong kho theo dạng traceLetter', () => {
  const letter = { id: 'l9001', glyph: 'f', kind: 'consonant' as const, sound: 'ép', reviewed: true,
    traceGuide: { width: 440, strokes: ['M 150 240 L 150 500', 'M 100 320 L 220 320'] } };
  setContentSource({ ...BUNDLED, letters: [...BUNDLED.letters, letter] });
  const ref = { type: 'traceLetter' as const, letter: 'l9001' as const };
  expect(refKey(ref)).toBe('traceLetter:l9001');
  expect(parseRefKey('traceLetter:l9001')).toEqual(ref);
  expect(parseRefKey('traceLetter:a')).toBeNull();
  const item = buildItem(ref, 1);
  expect(item.kind).toBe('trace');
  const { container } = render(<TraceExercise item={item as TraceItem} onDone={vi.fn()} />);
  expect(screen.getByLabelText('Khung tô f, nét 1 trên 2')).toBeTruthy();
  expect(container.querySelector('path[d="M 150 240 L 150 500"]')).toBeTruthy();
});

it('chữ chưa có traceGuide hiện ngay nút Tiếp tục và không ném lỗi khi vẽ hoặc đổi sang chữ thiếu nét', () => {
  const noGuide = { id: 'l9002', glyph: 'j', kind: 'consonant' as const, sound: 'gi', reviewed: true };
  setContentSource({ ...BUNDLED, letters: [...BUNDLED.letters, noGuide] });
  const onDone = vi.fn();
  const { rerender } = render(<TraceExercise item={itemA} onDone={onDone} />);
  const board = screen.getByRole('application', { name: 'Khung tô a, nét 1 trên 2' });
  fireEvent(board, pointerEvent('pointerdown', 70, 400));
  rerender(<TraceExercise item={{ kind: 'trace', key: 'traceLetter:l9002', prompt: 'Tô theo nét', glyph: 'l9002' }} onDone={onDone} />);
  expect(screen.getByText(/Chưa có nét mẫu cho “j”/)).toBeTruthy();
  expect(() => fireEvent(window, pointerEvent('pointerup', 200, 400))).not.toThrow();
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
  expect(onDone).toHaveBeenCalledWith({ key: 'traceLetter:l9002', correct: true, skipped: false, quality: 5, answer: 'l9002' });
});

it('kéo ngắn không sang nét kế; kéo đủ dài sang nét kế và hiện nút Tiếp tục khi xong', async () => {
  const onDone = vi.fn();
  render(<ExerciseView item={itemA} onDone={onDone} />);
  const board = await screen.findByRole('application', { name: 'Khung tô a, nét 1 trên 2' });
  expect(board.querySelectorAll('.trace-dot').length).toBe(1);
  expect(board.querySelector('.trace-num')?.textContent).toBe('1');

  // view = { minX: 30, minY: -300, box: 900 } => clientX = svgX - 30, clientY = svgY + 300
  // Nét 1: (100, 100) -> (860, 100) => client (70, 400) -> (830, 400)
  // Vạch ngang ngoài chữ không đạt
  drag(board, [70, 600], [830, 600]);
  expect(board.getAttribute('data-stroke-index')).toBe('0');
  // Kéo quá ngắn trên nét 1 chưa đạt
  drag(board, [70, 400], [170, 400]);
  expect(board.getAttribute('data-stroke-index')).toBe('0');
  expect(screen.queryByRole('button', { name: 'Tiếp tục' })).toBeNull();

  // Tô ngược chiều chưa đạt
  drag(board, [830, 400], [70, 400]);
  expect(board.getAttribute('data-stroke-index')).toBe('0');

  // Tô đúng nét 1 => sang nét 2 và có thông báo aria-live
  drag(board, [70, 400], [830, 400]);
  expect(board.getAttribute('data-stroke-index')).toBe('1');
  expect(board.getAttribute('aria-label')).toBe('Khung tô a, nét 2 trên 2');
  expect(board.querySelector('.trace-num')?.textContent).toBe('2');
  expect(screen.getByRole('status').textContent).toContain('Xong nét 1/2');

  // Nét 2: (100, 200) -> (360, 200) => client (70, 500) -> (330, 500)
  // Kéo ngắn hoặc lệch hướng chưa đạt; tô bám nét 2 thì xong
  drag(board, [70, 500], [120, 500]);
  expect(board.getAttribute('data-stroke-index')).toBe('1');
  drag(board, [70, 500], [70, 720]);
  expect(board.getAttribute('data-stroke-index')).toBe('1');
  drag(board, [70, 500], [330, 500]);
  expect(board.getAttribute('data-stroke-index')).toBe('2');
  expect(screen.getByRole('status').textContent).toContain('Đã tô xong 2 nét');

  const nextBtn = screen.getByRole('button', { name: 'Tiếp tục' });
  fireEvent.click(nextBtn);
  expect(onDone).toHaveBeenCalledWith({ key: 'trace:a', correct: true, skipped: false, quality: 5, answer: 'a' });
});

it('nút Bỏ qua trả kết quả skipped = true', () => {
  const onDone = vi.fn();
  render(<TraceExercise item={itemA} onDone={onDone} />);
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua' }));
  expect(onDone).toHaveBeenCalledWith({ key: 'trace:a', correct: true, skipped: true, quality: 5, answer: 'a' });
});

it('nút Xóa làm lại từ nét 1', () => {
  render(<TraceExercise item={itemA} onDone={vi.fn()} />);
  const board = screen.getByRole('application');
  drag(board, [70, 400], [830, 400]);
  expect(board.getAttribute('data-stroke-index')).toBe('1');
  fireEvent.click(screen.getByRole('button', { name: 'Xóa' }));
  expect(board.getAttribute('data-stroke-index')).toBe('0');
  expect(screen.getByRole('status').textContent).toContain('Đã xóa');
});

it('tôn trọng prefers-reduced-motion khi xem lại nét viết', () => {
  const raf = vi.fn(() => 1);
  vi.stubGlobal('requestAnimationFrame', raf);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  render(<TraceExercise item={itemA} onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Xem lại nét viết' }));
  expect(raf).not.toHaveBeenCalled();
  expect(screen.getByRole('application').querySelectorAll('.trace-done').length).toBe(2);
});

it('khóa thiếu nét hiện ngay nút Tiếp tục', () => {
  const onDone = vi.fn();
  render(<TraceExercise item={{ ...itemA, glyph: 'missing' as TraceItem['glyph'] }} onDone={onDone} />);
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
  expect(onDone).toHaveBeenCalledWith({ key: 'trace:a', correct: true, skipped: false, quality: 5, answer: 'missing' });
});

it('dấu thanh dùng tên tiếng Anh dễ hiểu trong aria-label khi uiLanguage = en', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'en' });
  render(<TraceExercise item={{ kind: 'trace', key: 'trace:huyen', prompt: 'Trace the strokes', glyph: 'huyen' }} onDone={vi.fn()} />);
  expect(screen.getByRole('application', { name: 'Tracing pad for falling tone, stroke 1 of 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Replay strokes' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
});
