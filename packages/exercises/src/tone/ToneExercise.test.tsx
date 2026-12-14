import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { playText } from '../audio/coursePlayer';
import ToneExercise from './ToneExercise';

vi.mock('../audio/coursePlayer', () => ({ playText: vi.fn() }));
const recorder = vi.hoisted(() => vi.fn());
vi.mock('./useToneRecorder', () => ({ useToneRecorder: recorder }));
vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
beforeEach(() => { recorder.mockReturnValue({ status: 'idle' }); });
afterEach(cleanup);
vi.mock('./ContourChart', () => ({ ContourChart: () => null }));

it('plays the sample with the dialect assigned to the exercise', () => {
  render(<ToneExercise item={{ kind: 'tone', key: 'sample', prompt: '', word: 'mã', tone: 'nga', voice: 'north' }} onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /nghe mẫu|play sample/i }));
  expect(playText).toHaveBeenCalledWith('mã', 'north');
});

const tone = { kind: 'tone', key: 'tone', prompt: '', word: 'mã', tone: 'nga', voice: 'north' } as const;
const mic = () => screen.getByRole('button', { name: /Bắt đầu ghi âm|Start recording/ });

it.each([true, false])('đã chấm thì không thu đè trong bài (còn lượt: %s)', (retryAtEnd) => {
  const start = vi.fn();
  const onDone = vi.fn();
  recorder.mockReturnValue({ status: 'done', start, result: { targetScore: { score: 30 }, bestMatch: 'ngang' } });
  render(<ToneExercise item={tone} retryAtEnd={retryAtEnd} onDone={onDone} />);
  fireEvent.click(mic());
  expect(start).not.toHaveBeenCalled();
  expect(screen.queryByText(/Bấm để thử lại|Tap to try again/)).toBeNull();
  expect(Boolean(screen.queryByText(/ở cuối bài|end of the lesson/))).toBe(retryAtEnd);
  fireEvent.click(screen.getByRole('button', { name: /Tiếp →|Next →/ }));
  expect(onDone).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ correct: false, score: 30 }));
});

it('ngoài bài học vẫn thu lại được sau khi có điểm', () => {
  const start = vi.fn();
  recorder.mockReturnValue({ status: 'done', start, result: { targetScore: { score: 30 }, bestMatch: 'ngang' } });
  render(<ToneExercise item={tone} onDone={vi.fn()} />);
  fireEvent.click(mic());
  expect(start).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/ở cuối bài|end of the lesson/)).toBeNull();
});

it('chưa có điểm do lỗi mic vẫn được thu lại hoặc bỏ qua', () => {
  const start = vi.fn();
  const skip = vi.fn();
  recorder.mockReturnValue({ status: 'error', error: 'failed', start });
  render(<ToneExercise item={tone} retryAtEnd onDone={vi.fn()} onSkip={skip} />);
  fireEvent.click(mic());
  expect(start).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: /Không nói được|speak now/ }));
  expect(skip).toHaveBeenCalledTimes(1);
});
