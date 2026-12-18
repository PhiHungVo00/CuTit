import { useEffect, useRef } from 'react';
import { PitchReferenceFlyweight } from '@vietlearning/content';
import { useLearner } from '@vietlearning/state';
import { Icon, scrollExerciseFeedback } from '@vietlearning/ui';
import { answerFeedback, FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import { playText } from '../audio/coursePlayer';
import { SlowButton } from '../audio/SlowButton';
import type { ExerciseItem, ExerciseResult } from '../types';
import { ContourChart } from './ContourChart';
import { MAX_RECORD_MS, useToneRecorder } from './useToneRecorder';
import { verdict } from './verdict';

type ToneItem = Extract<ExerciseItem, { kind: 'tone' }>;

/**
 * Luyện thanh trong phiên học: nghe mẫu → ghi âm → A1 (F0) + A2 (so contour) chấm điểm.
 * Luôn có nút “Không nói được lúc này” (micro bị từ chối, nơi công cộng, máy ảo không có micro): bỏ qua, không tính sai.
 */
export default function ToneExercise({ item, retryAtEnd, onDone, onSkip, xpTone }: { item: ToneItem; retryAtEnd?: boolean; onDone(r: ExerciseResult): void; onSkip?(): void; xpTone?: (wav: ArrayBuffer) => void }) {
  const t = useT();
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  const tone = PitchReferenceFlyweight.get(item.tone);
  const { status, error, result, level, start, stop } = useToneRecorder(item.tone, undefined, xpTone);
  const recording = status === 'recording' || status === 'starting';
  const feedbackRef = useRef<HTMLDivElement>(null);
  // Điểm đã chấm trong bài phải được giữ đến khi bấm Tiếp. Lỗi thu âm chưa có điểm thì vẫn cho thử lại.
  const scored = Boolean(result && retryAtEnd !== undefined);
  const v = result ? verdict(result.targetScore.score, result.bestMatch === item.tone) : null;
  const best = result ? PitchReferenceFlyweight.get(result.bestMatch) : null;

  useEffect(() => {
    if (v) answerFeedback(v !== 'bad');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => {
    if (status === 'done' || status === 'error') scrollExerciseFeedback(feedbackRef.current);
  }, [status]);

  return (
    <div className="ex-stack">
      <div className="ex-head">
        <p lang="vi" className="ex-word">
          {item.word}
        </p>
        <div className="ex-actions">
          <button type="button" onClick={() => void playText(item.word, item.voice)} className="quiet">
            <Icon name="loa" size={20} />
            {t('playSample')}
          </button>
          <SlowButton text={item.word} dialect={item.voice} />
        </div>
      </div>
      <p className="caption">{en ? tone.descriptionEn : tone.description}</p>
      <ContourChart reference={tone.contour} learner={result?.contour ?? null} label={t('chartLabel', { tone: (en ? tone.nameEn : tone.name).toLowerCase() })} />

      <div className="mic-box">
        <button
          type="button"
          onClick={() => (recording ? void stop() : void start())}
          disabled={scored || status === 'analyzing' || status === 'starting'}
          aria-pressed={recording}
          aria-label={recording ? t('stopRec') : t('startRec')}
          className="mic"
        >
          {status === 'recording' && (
            <span aria-hidden="true" className="mic-ring" style={{ transform: `scale(${1 + level * 0.35})`, opacity: 0.35 + level * 0.5 }} />
          )}
          <span aria-hidden="true">{recording ? '⏹️' : '🎙️'}</span>
        </button>
        <p className="caption mic-state" aria-live="polite">
          {status === 'idle' && t('status.idle')}
          {status === 'starting' && t('status.starting')}
          {status === 'recording' && t('status.recording', { s: MAX_RECORD_MS / 1000 })}
          {status === 'analyzing' && t('status.analyzing')}
          {!scored && (status === 'done' || status === 'error') && t('status.again')}
        </p>
      </div>

      <div ref={feedbackRef} className="ex-stack scroll-mb-[calc(80px+env(safe-area-inset-bottom))]">
        {error && (
          <p role="alert" className="feedback wrong">
            {t(`err.${error}`)}
          </p>
        )}
        {result && v && best && (
          <div role="status" className={`ct-feedback feedback${v === 'bad' ? ' wrong' : ''}`}>
            <div className={`reaction ${v === 'bad' ? 'coach' : 'praise'}`}>
              <FeedbackMascot correct={v !== 'bad'} />
              <div>
                <strong>{t(`verdict.${v}`)}</strong>
                <span>{t('toneScore', { score: result.targetScore.score })}</span>
                {v === 'bad' && retryAtEnd && <span className="mt-1 block font-bold">{t('retryAtEnd')}</span>}
                {result.bestMatch !== item.tone && <span>{t('soundsLike', { tone: (en ? best.nameEn : best.name).toLowerCase() })}</span>}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onDone({ key: item.key, correct: v !== 'bad', skipped: false, quality: v === 'good' ? 5 : v === 'ok' ? 3 : 1, answer: item.word, score: result.targetScore.score, tone: item.tone })
              }
              className="cta urgent"
            >
              {t('next')}
            </button>
          </div>
        )}
        {!result && onSkip && (
          <button type="button" onClick={onSkip} disabled={recording} className="quiet cant">
            {t('cantSpeak')}
          </button>
        )}
      </div>
    </div>
  );
}
