import { useEffect, useRef, useState } from 'react';
import { playText } from '../audio/coursePlayer';
import { SlowButton } from '../audio/SlowButton';
import { ExplainButton } from '../explain/ExplainButton';
import { Icon } from '@vietlearning/ui';
import { answerFeedback, FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import { MediaImage, useMediaUrl } from '../media/MediaImage';
import type { ExerciseItem, ExerciseResult } from '../types';

type ChoiceItem = Extract<ExerciseItem, { kind: 'choice' }>;

/** Đọc từ/câu: tệp dựng sẵn theo miền nếu đã tải gói, không thì TTS của máy (GĐ2) */
export const say = (text: string) => playText(text);

/**
 * Trắc nghiệm / nghe chọn / điền từ / chọn đại từ (A6) / từ theo miền (A7): cùng một dạng “chọn một đáp án”.
 * Phản hồi ngay sau khi chọn (đúng/sai + giải thích), bấm Tiếp mới trả kết quả.
 * Dạng nghe có nút “Không nghe được lúc này” (máy không có giọng Việt, đang ở nơi công cộng): bỏ qua, không tính sai.
 */
export function ChoiceExercise({ item, onDone, onSkip, headingId }: { item: ChoiceItem; onDone(r: ExerciseResult): void; onSkip?(): void; headingId?: string }) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const [failedImage, setFailedImage] = useState<string>();
  const [startedListening, setStartedListening] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const intro = item.variant === 'pickImage' || item.variant === 'listenPick';
  const url = useMediaUrl(item.variant === 'pickImage' ? item.image : undefined);
  const image = url && url !== failedImage && !startedListening ? item.image : undefined;
  const listen = item.variant === 'listen' || (intro && !image);
  const sound = image ? undefined : item.speak;
  const prompt = intro ? t(image ? 'pickImagePrompt' : 'listenPickPrompt') : item.prompt;

  useEffect(() => {
    if (item.variant === 'listen' && item.speak) void say(item.speak);
  }, [item]);

  useEffect(() => {
    if (chosen !== null) feedbackRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [chosen]);

  const correct = chosen === item.answer;
  return (
    <div className="flex flex-col gap-3">
      {intro && <h2 id={headingId} className="m-0 text-lg font-extrabold leading-snug text-ink">{prompt}</h2>}
      {image && <MediaImage id={image} alt="" onUnavailable={() => setFailedImage(url)} className="mx-auto size-32 object-contain" />}
      {item.display && (
        <p lang="vi" className="m-0 rounded-xl bg-sunken p-3 text-xl font-extrabold text-ink">
          {item.display}
        </p>
      )}
      {item.hint && <p className="m-0 text-sm text-ink-soft">{item.hint}</p>}
      {sound && (
        <div className="flex flex-wrap gap-2" onClickCapture={item.variant === 'pickImage' ? () => setStartedListening(true) : undefined}>
          <button type="button" onClick={() => void playText(sound, item.voice)} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line bg-surface-2 px-4 font-bold text-ink">
            <Icon name="loa" size={20} />
            {t(intro ? 'teachListen' : 'replay')}
          </button>
          <SlowButton text={sound} dialect={item.voice} />
          {listen && onSkip && chosen === null && (
            <button type="button" onClick={onSkip} className="min-h-12 rounded-xl border border-line bg-surface px-4 text-sm font-bold text-ink-soft">
              {t('cantListen')}
            </button>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-2" role="group" aria-label={t('choices')}>
        {item.options.map((o, idx) => {
          const state = chosen === null ? 'idle' : o === item.answer ? 'right' : o === chosen ? 'wrong' : 'idle';
          return (
            <button
              key={o}
              type="button"
              disabled={chosen !== null}
              onClick={() => {
                if (item.variant === 'pickImage' && !image) setStartedListening(true);
                setChosen(o);
                answerFeedback(o === item.answer);
              }}
              // trắc nghiệm nghĩa Việt → Anh (có từ được đọc): lựa chọn là tiếng Anh; còn lại là tiếng Việt
              lang={item.variant === 'meaning' && item.speak ? undefined : 'vi'}
              className={[
                'flex min-h-14 items-center gap-3 break-words rounded-2xl border-2 px-3 py-2 text-left text-base font-bold',
                state === 'right' ? 'ct-pop border-accent bg-accent text-accent-ink' : state === 'wrong' ? 'ct-shake border-danger bg-danger-soft text-danger-ink' : 'border-line bg-surface text-ink'
              ].join(' ')}
            >
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-sm font-extrabold text-ink-soft">
                {String.fromCharCode(65 + idx)}
              </span>
              <span className="min-w-0 flex-1">{o}</span>
            </button>
          );
        })}
      </div>
      {chosen !== null && (
        <div ref={feedbackRef} role="status" className={['ct-feedback scroll-mb-[calc(80px+env(safe-area-inset-bottom))] rounded-2xl p-3 text-[15px]', correct ? 'bg-accent-soft text-heading' : 'bg-danger-soft text-danger-ink'].join(' ')}>
          <div className="flex items-center gap-3">
            <FeedbackMascot correct={correct} />
            <strong>{correct ? t('right') : t('wrong', { answer: item.answer })}</strong>
          </div>
          {item.explanation}
          {!correct && <ExplainButton request={{ kind: 'choice', question: [prompt, item.display].filter(Boolean).join(' — '), answer: item.answer, userAnswer: chosen }} />}
          <button
            type="button"
            onClick={() => onDone({ key: item.key, correct, skipped: false, quality: correct ? 5 : 1, answer: item.answer })}
            className="ct-button--primary mt-3 block min-h-12 w-full rounded-2xl bg-accent font-extrabold text-accent-ink"
          >
            {t('next')}
          </button>
        </div>
      )}
    </div>
  );
}
