import { useEffect, useRef } from 'react';
import { Icon, scrollExerciseFeedback } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { answerFeedback, FeedbackMascot } from '../feedback';
import { ExplainButton } from '../explain/ExplainButton';
import { useT } from '../i18n';
import { say } from '../choice/ChoiceExercise';
import { SlowButton } from '../audio/SlowButton';
import type { ExerciseItem, ExerciseResult } from '../types';
import { useSentenceBuilder } from './useSentenceBuilder';

type BuildItem = Extract<ExerciseItem, { kind: 'build' }>;

/** Ghép câu trong phiên học: chạm từ theo thứ tự, kiểm tra MỘT lần bằng A8, sai thì xem câu đúng + lời giải thích. */
export function SentenceExercise({ item, retryAtEnd, seed, onDone }: { item: BuildItem; seed: number; retryAtEnd?: boolean; onDone(r: ExerciseResult): void }) {
  const t = useT();
  const b = useSentenceBuilder(item.sentence, seed);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const s = item.sentence;
  const sentence = b.placed.map((i) => s.tokens[i].text).join(' ');
  const correctSentence = s.accepted[0].map((i) => s.tokens[i].text).join(' ');

  useEffect(() => {
    if (b.result) scrollExerciseFeedback(feedbackRef.current);
  }, [b.result]);

  const done = (correct: boolean) => onDone({ key: item.key, selected: [...b.placed], correct, skipped: false, quality: correct ? 4 : 1, answer: correctSentence });

  return (
    <div>
      <div className="encounter">
        <div className="person">
          <img className="cast" src={CU_CAST.elder} alt="Bà Năm" width={64} height={79} decoding="async" />
        </div>
        <div>
          <p className="eyebrow">Bà Năm</p>
          <p>{t('tapWords')}</p>
        </div>
      </div>
      <h3 className="tray-label">
        {t('yourSentence')} <span>{t('phraseCount', { n: b.placed.length, m: s.tokens.length })}</span>
      </h3>
      <div aria-label={t('yourSentence')} role="group" className="phrase">
        {b.placed.map((tokIdx, pos) => {
          const wrong = b.result && !b.result.valid && b.result.misplaced.includes(pos);
          return (
            <button
              key={tokIdx}
              type="button"
              lang="vi"
              disabled={Boolean(b.result)}
              onClick={() => b.remove(pos)}
              aria-label={t('remove', { word: s.tokens[tokIdx].text })}
              className="quiet word"
              data-result={b.result ? (wrong ? 'wrong' : b.result.valid ? 'right' : undefined) : undefined}
            >
              {s.tokens[tokIdx].text}
            </button>
          );
        })}
        {Array.from({ length: Math.max(0, s.tokens.length - b.placed.length) }, (_, i) => (
          <span key={`slot-${i}`} className="slot" aria-hidden="true" />
        ))}
      </div>

      <p className="tray-label">{t('wordPieces')}</p>
      <div role="group" aria-label={t('wordBank')} className="replies phrase-bank">
        {b.pool.map((tokIdx) => (
          <button key={tokIdx} type="button" lang="vi" disabled={b.placed.includes(tokIdx) || Boolean(b.result)} onClick={() => b.place(tokIdx)} className="quiet word">
            {s.tokens[tokIdx].text}
          </button>
        ))}
      </div>

      {!b.result && (
        <div className="thumb-bar two">
          <button type="button" onClick={b.undo} disabled={!b.canUndo} className="quiet">
            {t('undo')}
          </button>
          <button type="button" onClick={() => answerFeedback(b.check().valid)} disabled={!b.complete} className="cta urgent">
            {t('check')}
          </button>
        </div>
      )}

      <div ref={feedbackRef} className="scroll-mb-[calc(80px+env(safe-area-inset-bottom))]">
        {b.result?.valid && (
          <div role="status" className="ct-feedback feedback">
            <div className="reaction praise">
              <FeedbackMascot correct />
              <div>
                <strong>{t('correct', { sentence })}</strong>
              </div>
              <span className="flex shrink-0 gap-2">
                <button type="button" aria-label={t('listenSentence')} onClick={() => say(sentence)} className="quiet">
                  <Icon name="loa" size={20} />
                </button>
                <SlowButton text={sentence} />
              </span>
            </div>
            <button type="button" onClick={() => done(true)} className="cta urgent">
              {t('next')}
            </button>
          </div>
        )}
        {b.result && !b.result.valid && (
          <div role="status" className="ct-feedback feedback wrong">
            <div className="reaction coach">
              <FeedbackMascot correct={false} />
              <div>
                {b.result.errors.map((e) => (
                  <span key={e}>{e}</span>
                ))}
                <strong>{t('correctOrder', { sentence: correctSentence })}</strong>
                {retryAtEnd && <span className="mt-1 block font-bold">{t('retryAtEnd')}</span>}
              </div>
            </div>
            <ExplainButton request={{ kind: 'build', question: item.prompt, answer: correctSentence, userAnswer: sentence }} />
            <button type="button" onClick={() => done(false)} className="cta urgent">
              {t('next')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
