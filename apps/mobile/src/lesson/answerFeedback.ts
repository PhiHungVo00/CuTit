/** Âm và rung của kết quả, khớp `packages/exercises/src/feedback.tsx` và `apps/mfe-path/src/motivation/celebration.ts`. */
import { playSfx, triggerHaptic } from '../audio/appAudio';
import { getLearningState, streakWithFreezes } from './learningStore';

/** Gọi MỘT lần ở chỗ chốt đáp án, không gọi trong lúc render. */
export function answerFeedback(correct: boolean): void {
  playSfx(correct ? 'dung' : 'sai');
  triggerHaptic(correct ? 25 : 45);
}

export function currentStreak(now = new Date()): number {
  const { xpByDay, frozenDays } = getLearningState();
  return streakWithFreezes(xpByDay, frozenDays, now);
}

/** Gọi MỘT lần ngay sau khi ghi kết quả; lên chuỗi ngày thì thêm âm chuỗi sau tiếng hoàn thành. */
export function celebrateFinish(streakBefore: number): void {
  playSfx('hoan_thanh');
  triggerHaptic(40);
  if (currentStreak() > streakBefore) setTimeout(() => playSfx('chuoi_ngay'), 900);
}
