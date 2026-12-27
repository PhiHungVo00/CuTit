import { CU_CAST } from '@vietlearning/ui/cu';
import { useT } from './i18n';
import { haptic, playSfx } from '@vietlearning/shared/audio';

export function AudioUnavailable() {
  const t = useT();
  return <span role="status" className="text-sm text-ink-soft">{t('noPictureAudio')}</span>;
}

/** Âm + rung ngay lúc có kết quả đúng/sai (gọi MỘT lần ở chỗ chốt đáp án, không gọi trong lúc render). */
export function answerFeedback(correct: boolean): void {
  playSfx(correct ? 'dung' : 'sai');
  haptic(correct ? 'thanh-cong' : 'loi');
}

/** Truyện đạt khi đúng ≥ 2/3 số câu. Điểm chất lượng SM-2: đúng hết 5, đạt 3, chưa đạt 1. */
export function gradeStory(right: number, total: number): { correct: boolean; quality: number } {
  const correct = right >= Math.ceil((total * 2) / 3);
  return { correct, quality: right === total ? 5 : correct ? 3 : 1 };
}

/** Cu Tít khen khi đúng, động viên khi sai — chibi toàn thân của prototype (cùng bộ với Bà Năm, Mai). */
export function FeedbackMascot({ correct, size = 56 }: { correct: boolean; size?: number }) {
  const t = useT();
  return (
    <span className="answer-cue">
      <img
        className={correct ? 'cast praise' : 'cast'}
        src={CU_CAST[correct ? 'coach' : 'think']}
        alt={t(correct ? 'mascotPraise' : 'mascotCoach')}
        width={size}
        height={Math.round(size * 1.1)}
        decoding="async"
      />
      {correct && <i aria-hidden="true">✦</i>}
    </span>
  );
}
