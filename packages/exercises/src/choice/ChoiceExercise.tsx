import { useEffect, useRef, useState } from 'react';
import { requestIntroPicture, playText } from '../audio/coursePlayer';
import { SlowButton } from '../audio/SlowButton';
import { ExplainButton } from '../explain/ExplainButton';
import { Icon, scrollExerciseFeedback } from '@vietlearning/ui';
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
export function ChoiceExercise({ item, retryAtEnd, onDone, onSkip, headingId, onListenFallback }: { item: ChoiceItem; retryAtEnd?: boolean; onDone(r: ExerciseResult): void; onSkip?(): void; headingId?: string; onListenFallback?(on: boolean): void }) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const [failedImage, setFailedImage] = useState<string>();
  const [startedListening, setStartedListening] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const pictureAudio = useRef<AbortController>();
  const feedbackRef = useRef<HTMLDivElement>(null);
  const intro = item.variant === 'pickImage' || item.variant === 'listenPick';
  const url = useMediaUrl(item.variant === 'pickImage' ? item.image : undefined);
  const image = url && url !== failedImage && !startedListening ? item.image : undefined;
  const listen = item.variant === 'listen' || (intro && !image);
  // Đề tranh Nhập môn: nghe thay cho nhìn chỉ khi bấm; không đổi đề, không mở nút bỏ qua.
  const sound = image && (!item.voice || chosen !== null) ? undefined : item.speak;
  const prompt = intro ? t(image ? 'pickImagePrompt' : 'listenPickPrompt') : item.prompt;

  useEffect(() => () => pictureAudio.current?.abort(), [image, chosen]);

  // Câu tranh thiếu ảnh thì thành câu nghe: báo ra ngoài để tắt Bài nghe / “không nghe được” áp dụng như câu nghe.
  // Người học tự bấm nghe khi vẫn có ảnh thì không tính.
  useEffect(() => {
    if (item.variant === 'pickImage') onListenFallback?.(!image && !startedListening);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, startedListening, item.variant]);

  useEffect(() => {
    if (item.variant === 'listen' && item.speak) void say(item.speak);
  }, [item]);

  useEffect(() => {
    if (chosen !== null) scrollExerciseFeedback(feedbackRef.current);
  }, [chosen]);

  const correct = chosen === item.answer;
  return (
    <div className="flex flex-col gap-3">
      {intro && <h2 id={headingId} className="question">{prompt}</h2>}
      {image && (
        <div className="encounter lesson-scene teach-scene teach-pick">
          <MediaImage id={image} alt="" onUnavailable={() => setFailedImage(url)} className="teach-pic" />
        </div>
      )}
      {item.display && (
        <p lang="vi" className="m-0 rounded-xl bg-sunken p-3 text-xl font-extrabold text-ink">
          {item.display}
        </p>
      )}
      {item.hint && <p className="m-0 text-sm text-ink-soft">{item.hint}</p>}
      {sound && (
        <div className="flex flex-wrap gap-2" onClickCapture={item.variant === 'pickImage' && !image ? () => setStartedListening(true) : undefined}>
          <button type="button" onClick={() => {
            if (!image) return void playText(sound, item.voice);
            pictureAudio.current?.abort();
            pictureAudio.current = requestIntroPicture(sound, setUnavailable, item.voice);
          }} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line bg-surface-2 px-4 font-bold text-ink">
            <Icon name="loa" size={20} />
            {t(image ? 'hearPicture' : intro ? 'teachListen' : 'replay')}
          </button>
          {image && unavailable && <span role="status" className="text-sm text-ink-soft">{t('noPictureAudio')}</span>}
          {!image && <SlowButton text={sound} dialect={item.voice} />}
          {listen && onSkip && chosen === null && (
            <button type="button" onClick={onSkip} className="min-h-12 rounded-xl border border-line bg-surface px-4 text-sm font-bold text-ink-soft">
              {t('cantListen')}
            </button>
          )}
        </div>
      )}
      <div className="choices" role="group" aria-label={t('choices')}>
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
              className="choice"
              data-result={state === 'idle' ? undefined : state}
              aria-pressed={chosen === o}
            >
              <span aria-hidden="true">{String.fromCharCode(65 + idx)}</span>
              {o}
            </button>
          );
        })}
      </div>
      {chosen !== null && (
        <div ref={feedbackRef} role="status" className={['ct-feedback feedback scroll-mb-[calc(80px+env(safe-area-inset-bottom))]', correct ? '' : 'wrong'].join(' ')}>
          <div className={`reaction ${correct ? 'praise' : 'coach'}`}>
            <FeedbackMascot correct={correct} />
            <div>
              <strong>{correct ? t('right') : t('wrong', { answer: item.answer })}</strong>
              <span>{item.explanation}</span>
              {!correct && retryAtEnd !== undefined && item.glosses?.[chosen] && <span className="block">{item.glosses[chosen]}</span>}
              {!correct && retryAtEnd && <span className="mt-1 block font-bold">{t('retryAtEnd')}</span>}
            </div>
          </div>
          {!correct && <ExplainButton request={{ kind: 'choice', question: [prompt, item.display].filter(Boolean).join(' — '), answer: item.answer, userAnswer: chosen }} />}
          <button type="button" onClick={() => onDone({ key: item.key, selected: chosen, correct, skipped: false, quality: correct ? 5 : 1, answer: item.answer })} className="cta urgent">
            {t('next')}
          </button>
        </div>
      )}
    </div>
  );
}
