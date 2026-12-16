import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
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

  it('thiếu URL tranh thì chuyển ngay sang nghe chọn', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    mediaUrl.mockReturnValue(undefined);
    render(<ChoiceExercise item={picture} onDone={vi.fn()} />);
    expect(screen.queryByRole('img', { hidden: true })).toBeNull();
    expect(screen.getByText('Listen and choose')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Listen' })).toBeTruthy();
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
