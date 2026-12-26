import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ExerciseItem } from '@vietlearning/exercises';
import { learnerStore, setDeviceSettings } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { holdKindOf, isListening, SessionRunner } from './SessionRunner';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined), stop: vi.fn(async () => undefined) }) }));

const first = { type: 'meaning', word: 'w1', dir: 'vi-en' } as const;
const second = { ...first, word: 'w2' };
const id = 'path:meaning:w1:vi-en';
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const next = () => click('Tiếp →');
const hint = 'Bạn sẽ làm lại câu này ở cuối bài.';
const wrong = () => {
  const choices = within(screen.getByRole('group', { name: 'Lựa chọn' }));
  const option = choices.getAllByRole('button').find((el) => el !== choices.getByRole('button', { name: 'hello' }))!;
  fireEvent.click(option);
  return option.textContent!.slice(1);
};

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi', dialect: 'north' });
  progressStore.getState().resetProgress();
});
afterEach(cleanup);

describe('Câu sai trong phiên học', () => {
  it('đoạn đọc đúng 2/3 kết thúc ngay và đưa câu sai vào ôn tập', async () => {
    const finish = vi.fn();
    render(<SessionRunner refs={[{ type: 'story', story: 'st1' }]} seedKey="story" title="Đọc" onFinish={finish} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Trả lời câu hỏi/ }));
    for (const selected of ['Lan', 'em', 'Nam khỏe.']) {
      click(selected);
      next();
    }
    expect(learnerStore.getState().srs['path:story:st1']).toMatchObject({
      front: 'Gặp bạn mới — Nam gọi Lan là gì?', back: 'chị'
    });
    expect(progressStore.getState().mistakes).toEqual([expect.objectContaining({ key: 'story:st1' })]);
    expect(finish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ total: 3, firstTryCorrect: 2, accuracy: 2 / 3 }));
  });

  it('giải thích ngay, đi tiếp rồi mới làm lại; không tính hai lần lịch ôn, lỗi hoặc kết quả', () => {
    const finish = vi.fn();
    render(<SessionRunner refs={[first, second]} seedKey="u1l1" title="Xin chào!" onFinish={finish} onClose={vi.fn()} />);
    const chosen = wrong();
    const feedback = screen.getByRole('status').textContent!;
    expect(feedback).toContain('“xin chào” = hello.');
    expect(feedback).toContain(hint);
    expect(feedback).toContain(chosen);
    expect(screen.getByRole('heading').textContent).toContain('xin chào');
    next();
    expect(screen.getByRole('heading').textContent).toContain('cảm ơn');
    const due = learnerStore.getState().srs[id];
    expect(due).toMatchObject({ intervalDays: 1, repetitions: 0 });
    click('thank you');
    expect(screen.getByRole('status').textContent).not.toContain(hint);
    next();
    expect(finish).not.toHaveBeenCalled();
    expect(screen.getByRole('heading').textContent).toContain('xin chào');
    expect(screen.getByText('Làm lại')).toBeTruthy();
    expect(screen.getByText(/Câu 1\/2/)).toBeTruthy();
    click('hello');
    next();
    expect(finish).toHaveBeenCalledExactlyOnceWith({
      total: 2, firstTryCorrect: 1, accuracy: 0.5, mistakes: [id.slice(5)], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: []
    });
    expect(learnerStore.getState().attempts.map((a) => a.correct)).toEqual([false, true]);
    expect(learnerStore.getState().srs[id]).toBe(due);
    expect(progressStore.getState().mistakes).toHaveLength(1);
  });

  it('câu cuối sai liên tục vẫn kết thúc, không hứa làm thêm và không dời lịch ôn', () => {
    const finish = vi.fn();
    render(<SessionRunner refs={[first]} seedKey="u1l1" title="Xin chào!" onFinish={finish} onClose={vi.fn()} />);
    wrong();
    next();
    const due = learnerStore.getState().srs[id];
    wrong();
    next();
    wrong();
    expect(screen.getByRole('status').textContent).not.toContain(hint);
    next();
    expect(finish).toHaveBeenCalledTimes(1);
    expect(learnerStore.getState().attempts).toHaveLength(1);
    expect(learnerStore.getState().srs[id]).toBe(due);
  });

  it('phiên Ôn tập không áp dụng lời hẹn và khóa thu của bài chính', () => {
    render(<SessionRunner review refs={[first]} seedKey="mistakes-1" title="Ôn tập" onFinish={vi.fn()} onClose={vi.fn()} />);
    wrong();
    expect(screen.getByRole('status').textContent).not.toContain(hint);
  });

  it('bài vượt: không hẹn làm lại, chỉ chấm một lượt', () => {
    const finish = vi.fn();
    render(<SessionRunner refs={[first]} maxRetries={0} seedKey="u1l1" title="Kiểm tra" onFinish={finish} onClose={vi.fn()} />);
    wrong();
    expect(screen.getByRole('status').textContent).not.toContain(hint);
    next();
    expect(finish).toHaveBeenCalledWith(expect.objectContaining({ total: 1, accuracy: 0 }));
  });

  it('không nghe được: bỏ qua, không ghi sai hay hẹn ôn', () => {
    const finish = vi.fn();
    render(<SessionRunner refs={[{ type: 'listen', word: 'w1' }]} seedKey="u1l1" title="Nghe" onFinish={finish} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Không nghe được lúc này/ }));
    expect(finish).toHaveBeenCalledWith(expect.objectContaining({ total: 0, skipped: 1, mistakes: [] }));
    expect(learnerStore.getState().attempts).toHaveLength(0);
    expect(learnerStore.getState().srs).toEqual({});
  });
});

describe('Không nghe được và thoát giữa bài (bài có lưu phiên)', () => {
  beforeEach(() => localStorage.clear());
  const listen1 = { type: 'listen', word: 'w1' } as const;
  const listen2 = { type: 'listen', word: 'w2' } as const;
  const pick = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Lựa chọn' })).getByRole('button', { name }));

  it('câu nghe bỏ qua để dành (tắt cả câu nghe sau), không tính sai; vào lại chỉ làm nốt các câu đó rồi mới xong', () => {
    const finish = vi.fn();
    const refs = [listen1, second, listen2];
    const view = render(<SessionRunner refs={refs} seedKey="u1l1" saveKey="bai:u1l1" title="Nghe" onFinish={finish} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Không nghe được lúc này/ }));
    expect(screen.getByRole('heading').textContent).toContain('cảm ơn');
    pick('thank you');
    next();
    // câu nghe thứ hai tự để dành, không hiện ra
    expect(finish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ total: 1, firstTryCorrect: 1, pending: 2, mistakes: [] }));
    expect(learnerStore.getState().attempts).toHaveLength(1);
    view.unmount();

    const done = vi.fn();
    render(<SessionRunner refs={refs} seedKey="u1l1" saveKey="bai:u1l1" title="Nghe" onFinish={done} onClose={vi.fn()} />);
    expect(screen.getByText('1 / 3')).toBeTruthy();
    pick('xin chào');
    next();
    pick('cảm ơn');
    next();
    expect(done).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ total: 3, firstTryCorrect: 3, pending: 0 }));
    expect(localStorage.getItem('cutit:phien-do:v1:bai:u1l1')).toBeNull();
  });

  it('thoát giữa bài rồi mở lại: làm tiếp đúng câu đang dừng, câu đã làm không hỏi lại', () => {
    const finish = vi.fn();
    const view = render(<SessionRunner refs={[first, second]} seedKey="u1l1" saveKey="bai:u1l1" title="Xin chào!" onFinish={finish} onClose={vi.fn()} />);
    click('hello');
    next();
    expect(screen.getByRole('heading').textContent).toContain('cảm ơn');
    view.unmount();
    render(<SessionRunner refs={[first, second]} seedKey="u1l1" saveKey="bai:u1l1" title="Xin chào!" onFinish={finish} onClose={vi.fn()} />);
    expect(screen.getByRole('heading').textContent).toContain('cảm ơn');
    expect(screen.getByText('2 / 2')).toBeTruthy();
    click('thank you');
    next();
    expect(finish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ total: 2, firstTryCorrect: 2, pending: 0 }));
  });

  it('xong bài thì xóa phiên đã lưu, kể cả khi màn cha gỡ bộ chạy ngay lúc xong; mở lại là bài mới', () => {
    function Lesson() {
      const [done, setDone] = useState(false);
      return done ? <p>tổng kết</p> : <SessionRunner refs={[first, second]} seedKey="u1l1" saveKey="bai:u1l1" title="Xin chào!" onFinish={() => setDone(true)} onClose={vi.fn()} />;
    }
    const view = render(<Lesson />);
    click('hello');
    next();
    click('thank you');
    next();
    expect(screen.getByText('tổng kết')).toBeTruthy();
    expect(localStorage.getItem('cutit:phien-do:v1:bai:u1l1')).toBeNull();
    view.unmount();
    render(<Lesson />);
    expect(screen.getByText('1 / 2')).toBeTruthy();
  });

  it('tắt Bài nghe trong Cài đặt: câu nghe không hiện, không để dành, bài vẫn xong (như Duolingo)', () => {
    setDeviceSettings({ listeningExercises: false });
    try {
      const finish = vi.fn();
      render(<SessionRunner refs={[listen1, second]} seedKey="u1l1" saveKey="bai:u1l1" title="Nghe" onFinish={finish} onClose={vi.fn()} />);
      expect(screen.getByRole('heading').textContent).toContain('cảm ơn');
      pick('thank you');
      next();
      expect(finish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ total: 1, skipped: 1, pending: 0 }));
    } finally {
      setDeviceSettings({ listeningExercises: true });
    }
  });

  it('nội dung bài đổi thì không dùng phiên cũ, bắt đầu lại từ đầu', () => {
    const view = render(<SessionRunner refs={[first, second]} seedKey="u1l1" saveKey="bai:u1l1" title="Xin chào!" onFinish={vi.fn()} onClose={vi.fn()} />);
    click('hello');
    next();
    view.unmount();
    render(<SessionRunner refs={[second, first]} seedKey="u1l1" saveKey="bai:u1l1" title="Xin chào!" onFinish={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByRole('heading').textContent).toContain('cảm ơn');
  });
});

describe('isListening và holdKindOf', () => {
  const assembleBase: Extract<ExerciseItem, { kind: 'assemble' }> = {
    kind: 'assemble',
    key: 'assemble:s1',
    prompt: 'Ghép thành tiếng',
    target: { onset: 'l2', rime: 'l1', tone: 'ngang' },
    pieces: { onsets: ['', 'l2'], rimes: ['l1'], tones: ['ngang'] },
    text: 'ba',
    voice: 'north',
  };
  const storyItem: ExerciseItem = {
    kind: 'story',
    key: 'story:st1',
    prompt: 'Nghe truyện',
    title: 'T',
    titleEn: 'T',
    lines: [],
    questions: [],
  };
  const choiceItem = (variant: 'listen' | 'listenPick' | 'meaning'): ExerciseItem => ({
    kind: 'choice',
    key: `choice:${variant}`,
    variant,
    prompt: 'Đề',
    options: ['a'],
    answer: 'a',
    explanation: '',
  });
  const speakItem: ExerciseItem = {
    kind: 'speak',
    key: 'speak:s1',
    prompt: 'Đọc câu',
    text: 'xin chào',
    translation: 'hello',
  };
  const toneItem: ExerciseItem = {
    kind: 'tone',
    key: 'tone:ngang:ba',
    prompt: 'Đọc thanh',
    tone: 'ngang',
    word: 'ba',
  };

  it('tính mọi bài assemble là bài nghe, kể cả bài có ảnh (app không hiện ảnh)', () => {
    expect(isListening(assembleBase)).toBe(true);
    expect(holdKindOf(assembleBase)).toBe('listen');
    expect(isListening({ ...assembleBase, image: '' })).toBe(true);
    expect(holdKindOf({ ...assembleBase, image: '' })).toBe('listen');
    expect(isListening({ ...assembleBase, image: 'img-ba' })).toBe(true);
    expect(holdKindOf({ ...assembleBase, image: 'img-ba' })).toBe('listen');
  });

  it('giữ nguyên phân loại cho các dạng bài còn lại', () => {
    expect(isListening(storyItem)).toBe(true);
    expect(holdKindOf(storyItem)).toBe('listen');
    expect(isListening(choiceItem('listen'))).toBe(true);
    expect(holdKindOf(choiceItem('listen'))).toBe('listen');
    expect(isListening(choiceItem('listenPick'))).toBe(true);
    expect(holdKindOf(choiceItem('listenPick'))).toBe('listen');
    expect(isListening(choiceItem('meaning'))).toBe(false);
    expect(holdKindOf(choiceItem('meaning'))).toBeNull();
    expect(isListening(speakItem)).toBe(false);
    expect(holdKindOf(speakItem)).toBe('speak');
    expect(isListening(toneItem)).toBe(false);
    expect(holdKindOf(toneItem)).toBe('speak');
  });
});
