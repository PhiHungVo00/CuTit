import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { SessionRunner } from './SessionRunner';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined) }) }));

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
      total: 2, firstTryCorrect: 1, accuracy: 0.5, mistakes: [id.slice(5)], skipped: 0, weakTones: []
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
