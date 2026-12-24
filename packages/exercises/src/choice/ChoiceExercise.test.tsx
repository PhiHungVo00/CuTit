import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import * as coursePlayer from '../audio/coursePlayer';
import { buildItem } from '../build';
import { ChoiceExercise } from './ChoiceExercise';
import type { ExerciseItem } from '../types';

vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined) }) }));
const { mediaUrl } = vi.hoisted(() => ({ mediaUrl: vi.fn() }));
vi.mock('../media/mediaPacks', async (original) => ({ ...await original<object>(), mediaUrl }));

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(cleanup);

const item: Extract<ExerciseItem, { kind: 'choice' }> = {
  kind: 'choice',
  key: 'listen:w1',
  variant: 'listen',
  prompt: 'Nghe và chọn',
  speak: 'xin chào',
  options: ['tạm biệt', 'xin chào', 'cảm ơn'],
  answer: 'xin chào',
  explanation: '“xin chào” = hello.'
};

describe('ChoiceExercise', () => {
  it('chọn sai => hiện đáp án, Tiếp trả kết quả sai (quality 1)', () => {
    const onDone = vi.fn();
    render(<ChoiceExercise item={item} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'cảm ơn' }));
    expect(screen.getByRole('status').textContent).toContain('Đáp án: “xin chào”');
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp →' }));
    expect(onDone).toHaveBeenCalledWith({ key: 'listen:w1', selected: 'cảm ơn', correct: false, skipped: false, quality: 1, answer: 'xin chào' });
  });

  it('chọn đúng => kết quả đúng (quality 5); không đổi được lựa chọn sau khi chọn', () => {
    const onDone = vi.fn();
    render(<ChoiceExercise item={item} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'xin chào' }));
    expect(screen.getByRole('button', { name: 'tạm biệt' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp →' }));
    expect(onDone.mock.calls[0][0]).toMatchObject({ correct: true, quality: 5 });
  });

  it('dạng nghe có nút “Không nghe được lúc này” gọi onSkip', () => {
    const onSkip = vi.fn();
    render(<ChoiceExercise item={item} onDone={vi.fn()} onSkip={onSkip} />);
    fireEvent.click(screen.getByRole('button', { name: /Không nghe được lúc này/ }));
    expect(onSkip).toHaveBeenCalledOnce();
  });

  it('bảng phản hồi trượt vào (ct-feedback); ô đúng/sai đánh dấu bằng data-result, không rung', () => {
    render(<ChoiceExercise item={item} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'cảm ơn' }));
    expect(screen.getByRole('status').className).toContain('ct-feedback');
    // Thiết kế mới: không rung màn khi sai; trạng thái đúng/sai nằm ở data-result (CSS đổi màu viền/nền, 220 ms)
    expect(screen.getByRole('button', { name: 'cảm ơn' }).getAttribute('data-result')).toBe('wrong');
    expect(screen.getByRole('button', { name: 'xin chào' }).getAttribute('data-result')).toBe('right');
    expect(screen.getByRole('button', { name: 'tạm biệt' }).getAttribute('data-result')).toBeNull();
  });
});

describe('bài nhìn tranh hoặc nghe chọn', () => {
  const picture = { ...item, key: 'pickImage:s1', variant: 'pickImage', image: 'm1', voice: 'north' } as const;

  it.each([
    ['vi', 'Nghe thay cho tranh', '🔇 Không nghe được lúc này'],
    ['en', 'Listen instead', '🔇 Can’t listen now'],
  ] as const)('tranh có âm thay thế theo yêu cầu, không lộ đáp án hay mở đường bỏ qua (%s)', async (uiLanguage, label, skip) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    mediaUrl.mockReturnValue('https://example.test/cow.svg');
    const request = new AbortController();
    const play = vi.spyOn(coursePlayer, 'requestIntroPicture').mockReturnValue(request);
    try {
      const onDone = vi.fn();
      const onSkip = vi.fn();
      const { container } = render(<ChoiceExercise item={picture} onDone={onDone} onSkip={onSkip} />);
      const button = await screen.findByRole('button', { name: label });
      expect(play).not.toHaveBeenCalled();
      await waitFor(() => expect(container.querySelector('img')?.alt).toBe(''));
      expect(container.querySelector('[aria-label*="xin chào"], [title*="xin chào"]')).toBeNull();
      button.focus();
      fireEvent.click(button);
      expect(play).toHaveBeenCalledExactlyOnceWith(picture.speak, expect.any(Function), picture.voice);
      expect(document.activeElement).toBe(button);
      expect(container.querySelector('img')).toBeTruthy();
      expect(screen.queryByRole('button', { name: skip })).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
      expect(onDone).not.toHaveBeenCalled();
      expect(onSkip).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'cảm ơn' }));
      expect(screen.getByRole('button', { name: 'cảm ơn' }).getAttribute('data-result')).toBe('wrong');
      expect(request.signal.aborted).toBe(true);
    } finally {
      play.mockRestore();
    }
  });

  it.each([
    ['vi', 'Nghe thay cho tranh', 'Âm thanh chưa sẵn sàng. Thử lại.'],
    ['en', 'Listen instead', 'Audio unavailable. Try again.'],
  ] as const)('thiếu âm tranh thì báo ngay, vẫn chọn được, không mất tiêu điểm (%s)', async (uiLanguage, label, message) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    mediaUrl.mockReturnValue('https://example.test/cow.svg');
    const play = vi.spyOn(coursePlayer, 'requestIntroPicture')
      .mockImplementationOnce((_, report) => { report(true); return new AbortController(); })
      .mockImplementationOnce((_, report) => { report(false); return new AbortController(); });
    try {
      const onDone = vi.fn();
      const onSkip = vi.fn();
      render(<ChoiceExercise item={picture} onDone={onDone} onSkip={onSkip} />);
      const button = screen.getByRole('button', { name: label });
      button.focus();
      fireEvent.click(button);
      expect((await screen.findByRole('status')).textContent).toBe(message);
      expect(document.activeElement).toBe(button);
      expect(screen.getByRole('button', { name: 'cảm ơn' })).toHaveProperty('disabled', false);
      expect(onDone).not.toHaveBeenCalled();
      expect(onSkip).not.toHaveBeenCalled();
      fireEvent.click(button);
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
      expect(play).toHaveBeenCalledTimes(2);
    } finally {
      play.mockRestore();
    }
  });

  it('thiếu URL tranh thì chuyển ngay sang nghe chọn', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mediaUrl.mockReturnValue(undefined);
    render(<ChoiceExercise item={picture} onDone={vi.fn()} />);
    expect(screen.queryByRole('img', { hidden: true })).toBeNull();
    expect(screen.getByText('Listen and choose')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Listen' })).toBeTruthy();
  });

  it('tiếng dê dùng tranh đã duyệt khi gói tranh có URL', async () => {
    mediaUrl.mockReturnValue('https://example.test/goat.webp');
    const exercise = buildItem({ type: 'pickImage', target: { kind: 'syllable', id: 'y6' } }, 1);
    if (exercise.kind !== 'choice') throw new Error('Cần câu chọn tiếng dê');
    const { container } = render(<ChoiceExercise item={exercise} onDone={vi.fn()} />);
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.test/goat.webp'));
    expect(screen.getByRole('heading', { name: 'Hình này là gì?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'dê' })).toBeTruthy();
  });

  it('tranh của đề không lộ đáp án và chuyển sang nghe chọn khi ảnh hỏng', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mediaUrl.mockReturnValue('https://example.test/cow.svg');
    const { container } = render(<ChoiceExercise item={picture} onDone={vi.fn()} />);
    await screen.findByText('What is this?');
    const img = await waitFor(() => {
      const found = container.querySelector('img');
      expect(found).toBeTruthy();
      return found!;
    });
    expect(img.alt).toBe('');
    expect(img.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    fireEvent.error(img);
    expect(await screen.findByText('Listen and choose')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Listen' })).toBeTruthy();
  });

  it('báo câu tranh thành câu nghe khi thiếu ảnh, hết báo khi ảnh có lại', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mediaUrl.mockReturnValue(undefined);
    const onListenFallback = vi.fn();
    const props = { item: picture, onDone: vi.fn(), onListenFallback };
    const { rerender } = render(<ChoiceExercise {...props} />);
    expect(onListenFallback).toHaveBeenLastCalledWith(true);
    mediaUrl.mockReturnValue('https://example.test/cow.svg');
    rerender(<ChoiceExercise {...props} />);
    expect(onListenFallback).toHaveBeenLastCalledWith(false);
  });

  it('dùng tranh khi tải xong trước lúc người học thao tác', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mediaUrl.mockReturnValue(undefined);
    const props = { item: picture, onDone: vi.fn() };
    const { rerender } = render(<ChoiceExercise {...props} />);
    expect(screen.getByText('Listen and choose')).toBeTruthy();
    mediaUrl.mockReturnValue('https://example.test/cow.svg');
    rerender(<ChoiceExercise {...props} />);
    expect(screen.getByText('What is this?')).toBeTruthy();
  });

  it.each(['Listen', 'Listen slowly', 'xin chào'])('giữ đề nghe sau khi người học bấm %s', (name) => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mediaUrl.mockReturnValue(undefined);
    const props = { item: picture, onDone: vi.fn() };
    const { rerender } = render(<ChoiceExercise {...props} />);
    fireEvent.click(screen.getByRole('button', { name }));
    mediaUrl.mockReturnValue('https://example.test/cow.svg');
    rerender(<ChoiceExercise {...props} />);
    expect(screen.getByText('Listen and choose')).toBeTruthy();
    expect(screen.queryByText('What is this?')).toBeNull();
  });
});
