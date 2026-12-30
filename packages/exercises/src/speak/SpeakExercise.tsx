import { useCallback, useEffect, useRef, useState } from 'react';
import { PitchReferenceFlyweight, type ToneId } from '@vietlearning/content';
import type { AssessResponse, AssessWord } from '@vietlearning/contracts/api';
import { learnerStore, useLearner } from '@vietlearning/state';
import { Icon, scrollExerciseFeedback } from '@vietlearning/ui';
import { answerFeedback, FeedbackMascot } from '../feedback';
import { useT } from '../i18n';
import { say } from '../choice/ChoiceExercise';
import { SlowButton } from '../audio/SlowButton';
import { stopPlayback } from '../audio/coursePlayer';
import type { ExerciseItem, ExerciseResult } from '../types';
import { gradeAssess } from './grade';
import { MAX_SENTENCE_MS, assessOnGateway, useSentenceRecorder, type AssessFn } from './useSentenceRecorder';

type SpeakItem = Extract<ExerciseItem, { kind: 'speak' }>;

const STYLE: Record<Exclude<AssessWord['status'], 'extra'>, { cls: string; mark: string }> = {
  correct: { cls: 'bg-accent-soft text-heading', mark: '✓' },
  tone: { cls: 'bg-danger-soft text-ink underline decoration-wavy decoration-danger decoration-2 underline-offset-4', mark: '〜' },
  wrong: { cls: 'bg-danger-soft font-black text-danger-ink', mark: '✗' },
  missing: { cls: 'border border-dashed border-line-strong text-ink-muted line-through', mark: '∅' }
};

/**
 * Kết quả chấm câu kiểu ELSA: tô màu từng âm tiết (đúng / sai thanh / sai / thiếu), liệt kê từ nói thêm và
 * danh sách thanh lệch (từ chữ STT chép được, và từ cao độ A2 khi có). Mỗi từ có nhãn đọc màn hình đầy đủ.
 */
export function SpeakResult({ result }: { result: AssessResponse }) {
  const t = useT();
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  const tone = (id?: ToneId) => (id ? (en ? PitchReferenceFlyweight.get(id).nameEn : PitchReferenceFlyweight.get(id).name).toLowerCase() : '?');
  const shown = result.words.filter((w) => w.status !== 'extra' && w.expected);
  const extras = result.words.filter((w) => w.status === 'extra').map((w) => w.heard);
  const toneSlips = result.mock ? [] : shown.filter((w) => w.status === 'tone');
  const pitchSlips = shown.filter((w) => w.pitch && w.expectedTone && w.pitch.bestMatch !== w.expectedTone && w.status !== 'tone');

  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={t('speakWords')} className="m-0 flex list-none flex-wrap gap-1.5 p-0" lang="vi">
        {shown.map((w, i) => {
          const status = result.mock ? 'correct' : (w.status as keyof typeof STYLE);
          const label = result.mock
            ? w.expected!
            : t(`speak.${status}`, { w: w.expected!, need: tone(w.expectedTone), got: tone(w.heardTone), heard: w.heard ?? '' });
          return (
            <li
              key={i}
              aria-label={label}
              data-status={result.mock ? 'unchecked' : status}
              className={['rounded-lg px-2 py-1 text-lg font-bold', result.mock ? 'bg-surface-2 text-ink' : STYLE[status].cls].join(' ')}
            >
              {w.expected}
              {!result.mock && (
                <span aria-hidden="true" className="ml-1 text-xs">
                  {STYLE[status].mark}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {!result.mock && extras.length > 0 && <p className="m-0 text-sm text-ink-soft">{t('speakExtra', { words: extras.join(', ') })}</p>}
      {(toneSlips.length > 0 || pitchSlips.length > 0) && (
        <div className="rounded-xl border border-line bg-surface p-2">
          <p className="m-0 text-xs font-bold uppercase tracking-wide text-ink-muted">{t('speakToneList')}</p>
          <ul className="m-0 list-disc pl-5 text-sm text-ink">
            {toneSlips.map((w, i) => (
              <li key={`t${i}`}>{t('speakToneItem', { w: w.expected!, need: tone(w.expectedTone), got: tone(w.heardTone) })}</li>
            ))}
            {pitchSlips.map((w, i) => (
              <li key={`p${i}`}>{t('speakPitch', { w: w.expected!, need: tone(w.expectedTone), got: tone(w.pitch!.bestMatch) })}</li>
            ))}
          </ul>
        </div>
      )}
      {result.mock ? (
        <p className="m-0 text-sm text-ink-soft">{t('speakMock')}</p>
      ) : (
        result.transcript && <p className="m-0 text-sm text-ink-soft">{t('speakHeard', { t: result.transcript })}</p>
      )}
    </div>
  );
}

/**
 * Nói lại câu (A3 + A2): nghe mẫu → ghi âm cả câu → Gateway chấm từng âm tiết → tô màu.
 * Lần đầu: xin đồng ý gửi giọng nói (cùng khóa `consents.voice` với M1). Luôn có “Không nói được lúc này”.
 */
export default function SpeakExercise({ item, retryAtEnd, onDone, onSkip, onUnavailable = onSkip, assess, xpSpeak }: { item: SpeakItem; retryAtEnd?: boolean; onDone(r: ExerciseResult): void; onSkip?(): void; onUnavailable?(): void; assess?: AssessFn; xpSpeak?: () => { run: string; slot: number } | undefined }) {
  const t = useT();
  const { status, error, result, level, start, stop, reset, advanceResult } = useSentenceRecorder(item.text, assess ?? (xpSpeak ? (wav, text, signal, getToken) => assessOnGateway(wav, text, signal, xpSpeak(), true, getToken) : undefined), undefined, item.key);
  const consent = useLearner((s) => s.consents.voice === true);
  const [askConsent, setAskConsent] = useState(false);
  const recording = status === 'recording' || status === 'starting';
  const mediaBusy = recording || status === 'sending';
  const feedbackRef = useRef<HTMLDivElement>(null);
  const grade = result ? gradeAssess(result) : null;
  // Trong bài học, chỉ thu lại ngay khi chưa chấm được. Ngoài phiên giữ nút cũ.
  const allowRepeat = grade?.skipped || retryAtEnd === undefined;

  const advance = useCallback((scored: AssessResponse) => {
    const g = gradeAssess(scored);
    void advanceResult(scored, () => {
      if (g.skipped && onUnavailable) onUnavailable();
      else onDone({ key: item.key, correct: g.correct, skipped: g.skipped, quality: g.quality, answer: item.text, ...(g.skipped ? {} : { score: g.score }) });
    });
  }, [advanceResult, item.key, item.text, onDone, onUnavailable]);

  // A real successful verdict is visible briefly, then advances just as on RN.
  // Incorrect, unavailable/mock and skipped attempts still require the existing manual action.
  useEffect(() => {
    if (!result || result.mock || !result.transcript.trim() || !grade?.correct || grade.skipped) return;
    const timer = window.setTimeout(() => advance(result), 600);
    return () => window.clearTimeout(timer);
  }, [result, grade?.correct, grade?.skipped, advance]);

  // phản hồi một lần cho mỗi kết quả chấm thật (mock/bỏ qua không tính đúng/sai)
  useEffect(() => {
    if (result && grade && !result.mock && !grade.skipped) answerFeedback(grade.correct);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => {
    if (status === 'done' || error) scrollExerciseFeedback(feedbackRef.current);
  }, [status, error]);

  const onMic = () => {
    if (recording) return void stop();
    if (!consent) return setAskConsent(true);
    stopPlayback();
    void start();
  };

  return (
    <div className="ex-stack">
      <div className="ex-head">
        <div className="min-w-0">
          <p lang="vi" className="ex-word">
            {item.text}
          </p>
          <p className="caption">{item.translation}</p>
        </div>
        <div className="ex-actions" aria-disabled={mediaBusy}
          onClickCapture={e => { if (mediaBusy) { e.preventDefault(); e.stopPropagation(); } }}>
          <button type="button" disabled={mediaBusy} onClick={() => say(item.text)} className="quiet">
            <Icon name="loa" size={20} />
            {t('playSample')}
          </button>
          <SlowButton text={item.text} />
        </div>
      </div>

      {askConsent && (
        <div role="dialog" aria-labelledby="ct-speak-consent" className="feedback">
          <strong id="ct-speak-consent">
            {t('consentTitle')}
          </strong>
          <span>{t('consentBody')}</span>
          <div className="thumb-bar two">
            <button type="button" onClick={() => setAskConsent(false)} className="quiet">
              {t('consentNo')}
            </button>
            <button
              type="button"
              onClick={() => {
                learnerStore.getState().giveConsent('voice');
                setAskConsent(false);
                stopPlayback();
                void start();
              }}
              className="cta urgent"
            >
              {t('consentAgree')}
            </button>
          </div>
        </div>
      )}

      {!result && !askConsent && (
        <div className="mic-box">
          <button
            type="button"
            onClick={onMic}
            disabled={status === 'sending' || status === 'starting'}
            aria-pressed={recording}
            aria-label={recording ? t('speakStop') : t('speakRecord')}
            className="mic"
          >
            {status === 'recording' && (
              <span aria-hidden="true" className="mic-ring" style={{ transform: `scale(${1 + level * 0.35})`, opacity: 0.35 + level * 0.5 }} />
            )}
            <span aria-hidden="true">{recording ? '⏹️' : '🎙️'}</span>
          </button>
          <p className="caption mic-state" aria-live="polite">
            {status === 'idle' && t('speak.idle')}
            {status === 'starting' && t('status.starting')}
            {status === 'recording' && t('speak.recording', { s: MAX_SENTENCE_MS / 1000 })}
            {status === 'sending' && t('speak.sending')}
          </p>
        </div>
      )}

      <div ref={feedbackRef} className="ex-stack scroll-mb-[calc(80px+env(safe-area-inset-bottom))]">
        {error && (
          <p role="alert" className="feedback wrong">
            {error === 'no-speech' ? t('speak.err.failed') : error === 'network' || error === 'quota' || error === 'failed' ? t(`speak.err.${error}`) : t(`err.${error}`)}
          </p>
        )}
        {result && grade && (
          <div role="status" className={`ct-feedback feedback${result.mock || grade.correct ? '' : ' wrong'}`}>
            {!result.mock && (
              <div className={`reaction ${grade.correct ? 'praise' : 'coach'}`}>
                <FeedbackMascot correct={grade.correct} />
                <div>
                  <strong>{t(grade.correct ? (grade.score >= 90 ? 'verdict.good' : 'verdict.ok') : 'verdict.bad')}</strong>
                  <span>{t('speakScore', { score: grade.score })}</span>
                  {!grade.correct && !grade.skipped && retryAtEnd && <span className="mt-1 block font-bold">{t('retryAtEnd')}</span>}
                </div>
              </div>
            )}
            <SpeakResult result={result} />
            <div className={allowRepeat ? 'thumb-bar two' : 'thumb-bar'}>
              {allowRepeat && (
                <button type="button" onClick={reset} className="quiet">
                  {t('speakRetry')}
                </button>
              )}
              <button
                type="button"
                // mock (chưa chấm được chữ) => coi như bỏ qua: không ghi lượt sai, không tạo thẻ ôn
                onClick={() => advance(result)}
                className="cta urgent"
              >
                {t('next')}
              </button>
            </div>
          </div>
        )}
        {!result && onSkip && (
          <button type="button" onClick={onSkip} disabled={recording || status === 'sending'} className="quiet cant">
            {t('cantSpeak')}
          </button>
        )}
      </div>
    </div>
  );
}
