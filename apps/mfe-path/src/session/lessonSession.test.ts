import { describe, expect, it } from 'vitest';
import type { ExerciseRef } from '@vietlearning/content';
import { progressStore } from '@vietlearning/state/progress';
import { answer, current, isCard, isComplete, MAX_RETRIES, resumePending, startSession, summarize } from './lessonSession';
import { questionCount } from '../path/visibility';

const r = (word: string): ExerciseRef => ({ type: 'meaning', word, dir: 'vi-en' });
const key = (word: string) => `meaning:${word}:vi-en`;

describe('lessonSession', () => {
  it('truyện đạt 2/3 không quay lại, điểm và XP tính theo từng câu', () => {
    const s = startSession([{ type: 'story', story: 'st9' }]);
    const result = { key: current(s)!.key, correct: false, skipped: false, storyScore: { correct: 2, total: 3, passed: true } };
    const next = answer(s, result);
    const outcome = summarize(next);
    expect(next.done).toBe(true);
    expect(outcome).toMatchObject({ total: 3, firstTryCorrect: 2, accuracy: 2 / 3, mistakes: [result.key] });
    const progress = progressStore.getState();
    progress.resetProgress();
    expect(progress.completeLesson('story-test', outcome).xp).toBe(17);
    progress.resetProgress();
  });

  it.each([
    { traces: [true, true], teach: false, skipped: 2 },
    { traces: [true, true], teach: true, skipped: 2 },
    { traces: [false, false], teach: false, skipped: 0 },
    { traces: [false, true], teach: false, skipped: 0 },
    { traces: [], teach: true, skipped: 0 },
  ])('thẻ tô $traces và thẻ dạy $teach cho kết quả bỏ qua $skipped', ({ traces, teach, skipped }) => {
    const refs: ExerciseRef[] = traces.map(() => ({ type: 'trace', glyph: 'a' }));
    if (teach) refs.unshift({ type: 'teach', target: { kind: 'word', id: 'w1' } });
    let s = startSession(refs);
    if (teach) s = answer(s, { key: current(s)!.key, correct: true, skipped: false });
    for (const skip of traces) s = answer(s, { key: current(s)!.key, correct: !skip, skipped: skip });
    expect(s.done).toBe(true);
    expect(summarize(s)).toMatchObject({ total: 0, skipped, pending: 0 });
  });

  it('traceLetter hành xử giống trace trong isCard, questionCount, answer và summarize', () => {
    const ref: ExerciseRef = { type: 'traceLetter', letter: 'l9001' };
    expect(isCard(ref)).toBe(true);
    expect(questionCount([ref, { type: 'trace', glyph: 'a' }, r('w1')])).toBe(1);
    let s = startSession([ref, { type: 'trace', glyph: 'a' }]);
    s = answer(s, { key: 'traceLetter:l9001', correct: true, skipped: false });
    s = answer(s, { key: 'trace:a', correct: false, skipped: true });
    expect(s.done).toBe(true);
    expect(summarize(s)).toMatchObject({ total: 0, skipped: 0, pending: 0 });
  });

  it('bài vượt vẫn đếm truyện thành một mục và bỏ thẻ tô khỏi số câu', () => {
    let s = startSession([{ type: 'trace', glyph: 'a' }, { type: 'story', story: 'st9' }], 0);
    s = answer(s, { key: current(s)!.key, correct: false, skipped: true });
    s = answer(s, {
      key: current(s)!.key, correct: false, skipped: false, storyScore: { correct: 2, total: 3, passed: true }
    });
    expect(summarize(s)).toMatchObject({ total: 1, firstTryCorrect: 1, skipped: 0 });
  });

  it.each([false, true])('thẻ dạy chỉ qua bước (skipped=%s), không tính điểm hoặc thử lại', (skipped) => {
    const teach: ExerciseRef = { type: 'teach', target: { kind: 'word', id: 'w1' } };
    let s = startSession([teach, r('w1')]);
    s = answer(s, { key: 'teach:word:w1', correct: false, skipped });
    s = answer(s, { key: key('w1'), correct: false, skipped: false });
    expect(s.queue.map((q) => q.key)).toEqual(['teach:word:w1', key('w1'), key('w1')]);
    expect(summarize(s)).toEqual({ total: 1, firstTryCorrect: 0, accuracy: 0, mistakes: [key('w1')], skipped: 0, pending: 0, pendingSpeak: 0 });
  });

  it('câu sai quay lại cuối phiên; độ chính xác tính theo lần đầu', () => {
    let s = startSession([r('w1'), r('w2'), r('w3')]);
    expect(current(s)?.key).toBe(key('w1'));
    s = answer(s, { key: key('w1'), correct: true, skipped: false });
    s = answer(s, { key: key('w2'), correct: false, skipped: false });
    expect(s.queue.map((q) => q.key)).toEqual([key('w1'), key('w2'), key('w3'), key('w2')]);
    s = answer(s, { key: key('w3'), correct: true, skipped: false });
    expect(s.done).toBe(false);
    expect(current(s)?.attempt).toBe(2);
    s = answer(s, { key: key('w2'), correct: true, skipped: false });
    expect(s.done).toBe(true);
    expect(summarize(s)).toEqual({ total: 3, firstTryCorrect: 2, accuracy: 2 / 3, mistakes: [key('w2')], skipped: 0, pending: 0, pendingSpeak: 0 });
  });

  it('sai mãi vẫn kết thúc: mỗi câu quay lại tối đa MAX_RETRIES lần', () => {
    let s = startSession([r('w1'), r('w2')]);
    let steps = 0;
    while (!s.done && steps < 50) {
      s = answer(s, { key: current(s)!.key, correct: false, skipped: false });
      steps++;
    }
    expect(s.done).toBe(true);
    expect(steps).toBe(2 * (1 + MAX_RETRIES));
    expect(summarize(s).firstTryCorrect).toBe(0);
  });

  it('bỏ qua (không nghe/nói được) không tính sai và không quay lại', () => {
    let s = startSession([r('w1'), r('w2')]);
    s = answer(s, { key: key('w1'), correct: false, skipped: true });
    s = answer(s, { key: key('w2'), correct: true, skipped: false });
    expect(s.done).toBe(true);
    expect(summarize(s)).toMatchObject({ total: 1, firstTryCorrect: 1, accuracy: 1, mistakes: [], skipped: 1 });
  });

  it('ref trùng trong một bài vẫn được tính riêng; trả lời khóa không khớp câu hiện tại bị bỏ qua', () => {
    let s = startSession([r('w1'), r('w1')]);
    s = answer(s, { key: 'khác', correct: true, skipped: false });
    expect(s.pos).toBe(0);
    s = answer(s, { key: key('w1'), correct: true, skipped: false });
    s = answer(s, { key: key('w1'), correct: true, skipped: false });
    expect(summarize(s).total).toBe(2);
  });

  it('kiểm tra vượt unit (maxRetries 0): câu sai không quay lại', () => {
    let s = startSession([r('w1'), r('w2')], 0);
    s = answer(s, { key: key('w1'), correct: false, skipped: false });
    s = answer(s, { key: key('w2'), correct: true, skipped: false });
    expect(s.done).toBe(true);
    expect(summarize(s).accuracy).toBe(0.5);
  });

  it('không nghe được: câu nghe để dành, không tính sai nhưng bài chưa xong; vào lại làm nốt đúng câu đó', () => {
    let s = startSession([r('w1'), r('w2'), r('w3')]);
    s = answer(s, { key: key('w1'), correct: false, skipped: true, hold: 'listen' });
    expect(s.off).toEqual(['listen']);
    s = answer(s, { key: key('w2'), correct: true, skipped: false });
    s = answer(s, { key: key('w3'), correct: false, skipped: true, hold: 'listen' });
    expect(s.done).toBe(true);
    expect(isComplete(s)).toBe(false);
    expect(summarize(s)).toEqual({ total: 1, firstTryCorrect: 1, accuracy: 1, mistakes: [], skipped: 0, pending: 2, pendingSpeak: 0 });
    s = resumePending(s);
    expect(s.done).toBe(false);
    expect(s.off).toEqual([]);
    expect([current(s)?.key, current(s)?.attempt]).toEqual([key('w1'), 1]);
    s = answer(s, { key: key('w1'), correct: true, skipped: false });
    s = answer(s, { key: key('w3'), correct: false, skipped: false });
    // câu sai lúc làm nốt vẫn quay lại cuối phiên như thường
    expect(current(s)?.key).toBe(key('w3'));
    s = answer(s, { key: key('w3'), correct: true, skipped: false });
    expect(isComplete(s)).toBe(true);
    expect(summarize(s)).toMatchObject({ total: 3, firstTryCorrect: 2, pending: 0 });
  });

  it('bỏ qua câu nghe ở lượt làm lại (đã trả lời lần đầu) thì không để dành nữa', () => {
    let s = startSession([r('w1')]);
    s = answer(s, { key: key('w1'), correct: false, skipped: false });
    s = answer(s, { key: key('w1'), correct: false, skipped: true, hold: 'listen' });
    s = answer(s, { key: key('w1'), correct: false, skipped: true, hold: 'listen' });
    expect(isComplete(s)).toBe(true);
    expect(resumePending(s)).toBe(s);
  });

  it('không nói được: để dành câu nói như câu nghe, đếm riêng số câu nói còn lại', () => {
    const speak: ExerciseRef = { type: 'speak', sentence: 's1' };
    let s = startSession([speak, r('w1')]);
    const sk = current(s)!.key;
    s = answer(s, { key: sk, correct: false, skipped: true, hold: 'speak' });
    expect(s.off).toEqual(['speak']);
    s = answer(s, { key: key('w1'), correct: true, skipped: false, hold: undefined });
    expect(isComplete(s)).toBe(false);
    expect(summarize(s)).toMatchObject({ pending: 1, pendingSpeak: 1, skipped: 0 });
  });

  it('câu bị bỏ không để dành (đã tắt trong Cài đặt) thì không chặn bài', () => {
    let s = startSession([r('w1'), r('w2')]);
    s = answer(s, { key: key('w1'), correct: false, skipped: true });
    s = answer(s, { key: key('w2'), correct: true, skipped: false });
    expect(isComplete(s)).toBe(true);
    expect(summarize(s)).toMatchObject({ skipped: 1, pending: 0 });
  });

  it('phiên rỗng kết thúc ngay', () => {
    expect(startSession([]).done).toBe(true);
  });
});
