import { useEffect, useMemo, useRef, useState } from 'react';
import { SENTENCE_ITEMS, type SentenceBank } from '@vietlearning/content';
import { dueCards, learnerStore, useLearner } from '@vietlearning/state';
import { Link } from 'react-router-dom';
import { SlowListen, say } from '../listen';
import { answerFeedback, FeedbackMascot, useSentenceBuilder } from '@vietlearning/exercises';
import { Icon } from '@vietlearning/ui';
import { CU_CAST, CuScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import { useT } from '../i18n';

/** Chủ đề câu (dữ liệu tiếng Việt) => nhãn tiếng Anh */
const TOPIC_EN: Record<string, string> = {
  'Ăn uống': 'Food & drink',
  'Học tập': 'Study',
  'Thời tiết': 'Weather',
  'Gia đình': 'Family',
  'Chào hỏi': 'Greetings',
  'Du lịch': 'Travel',
  'Mua sắm': 'Shopping',
  'Đường phố': 'Getting around',
  'Thời gian': 'Time',
  'Thể thao': 'Sport',
  'Công việc': 'Work'
};

/** Hàng đợi: câu đến hạn ôn (SM-2) trước, rồi câu mới hợp trình độ (≤ level + 1) */
function buildQueue(level: number): SentenceBank[] {
  const due = dueCards(learnerStore.getState().srs)
    .filter((c) => c.itemRef.startsWith('sentence:'))
    .map((c) => SENTENCE_ITEMS.find((s) => `sentence:${s.id}` === c.itemRef))
    .filter((s): s is SentenceBank => Boolean(s));
  const fresh = SENTENCE_ITEMS.filter((s) => s.level <= Math.max(1, level + 1) && !due.includes(s));
  return [...due, ...fresh];
}

function Exercise({ item, seed, onNext }: { item: SentenceBank; seed: number; onNext: () => void }) {
  const t = useT();
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  const b = useSentenceBuilder(item, seed);
  const recordAttempt = useLearner((s) => s.recordAttempt);
  const addCard = useLearner((s) => s.addCard);
  const reviewCard = useLearner((s) => s.reviewCard);
  const feedbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (b.result) feedbackRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [b.result]);

  const onCheck = () => {
    const r = b.check();
    answerFeedback(r.valid);
    const ref = `sentence:${item.id}`;
    recordAttempt('sentence', r.valid);
    if (!r.valid) addCard({ itemRef: ref, front: item.translation, back: r.correctOrder.join(' '), source: 'sentence' });
    if (learnerStore.getState().srs[ref]) reviewCard(ref, r.valid ? 4 : 1);
  };

  const sentence = b.placed.map((i) => item.tokens[i].text).join(' ');

  return (
    <section role="region" aria-labelledby="ct-sb-prompt" className="q-card card">
      <p className="eyebrow">{t('levelTag', { topic: en ? (TOPIC_EN[item.topic] ?? item.topic) : item.topic, level: item.level })}</p>
      <h2 id="ct-sb-prompt" className="question">
        {item.translation}
      </h2>
      {!item.reviewed && <p className="caption">{t('unreviewed')}</p>}

      <div className="encounter">
        <div className="person">
          <img className="cast" src={CU_CAST.wave} alt="" width={64} height={70} decoding="async" />
        </div>
        <div>
          <p className="eyebrow">{t('cuSays')}</p>
          <p>{t('tapWords')}</p>
        </div>
      </div>

      {/* Hàng câu đang ghép: chạm một từ để gỡ ra */}
      <h3 className="tray-label">
        {t('yourSentence')} <span>{t('phraseCount', { n: b.placed.length, m: item.tokens.length })}</span>
      </h3>
      <div aria-label={t('yourSentence')} role="group" className="phrase">
        {b.placed.map((tokIdx, pos) => {
          const wrong = b.result && !b.result.valid && b.result.misplaced.includes(pos);
          return (
            <button
              key={tokIdx}
              type="button"
              onClick={() => b.remove(pos)}
              aria-label={t('remove', { word: item.tokens[tokIdx].text })}
              className="quiet word"
              data-result={wrong ? 'wrong' : undefined}
            >
              {item.tokens[tokIdx].text}
            </button>
          );
        })}
        {Array.from({ length: Math.max(0, item.tokens.length - b.placed.length) }, (_, i) => (
          <span key={`slot-${i}`} className="slot" aria-hidden="true" />
        ))}
      </div>

      {/* Kho từ còn lại */}
      <p className="tray-label">{t('wordPieces')}</p>
      <div role="group" aria-label={t('wordBank')} className="replies phrase-bank">
        {b.pool.map((tokIdx) => (
          <button key={tokIdx} type="button" disabled={b.placed.includes(tokIdx)} onClick={() => b.place(tokIdx)} className="quiet word">
            {item.tokens[tokIdx].text}
          </button>
        ))}
      </div>

      <div ref={feedbackRef} className="scroll-mb-[calc(80px+env(safe-area-inset-bottom))]">
        {b.result?.valid && (
          <div role="status" className="feedback">
            <div className="reaction praise">
              <FeedbackMascot correct />
              <div>
                <strong>{t('correct', { sentence })}</strong>
              </div>
              <span className="ex-actions">
                <button type="button" aria-label={t('listenSentence')} onClick={() => void say(sentence, 0.9)} className="quiet">
                  <Icon name="loa" size={20} />
                </button>
                <SlowListen text={sentence} base={0.9} className="quiet" />
              </span>
            </div>
          </div>
        )}
        {b.result && !b.result.valid && (
          <div role="alert" className="feedback wrong">
            <div className="reaction coach">
              <FeedbackMascot correct={false} />
              <div>
                {b.result.errors.map((e) => (
                  <span key={e}>{e}</span>
                ))}
                {b.result.hint && <span>{b.result.hint}</span>}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="thumb-bar two">
        <button type="button" className="quiet" onClick={b.undo} disabled={!b.canUndo || b.result?.valid}>
          {t('undo')}
        </button>
        {b.result?.valid ? (
          <button type="button" className="cta urgent" onClick={onNext}>
            {t('nextSentence')}
          </button>
        ) : (
          <>
            {b.result && (
              <button type="button" className="quiet" onClick={onNext}>
                {t('skip')}
              </button>
            )}
            <button type="button" className="cta urgent" onClick={onCheck} disabled={!b.complete}>
              {t('check')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/** Màn hình M8: ghép câu "đốt tre" — chạm để đặt từ, A8 chấm và giải thích lỗi trật tự. */
export function SentenceBuilderScreen() {
  const t = useT();
  const level = useLearner((s) => s.profile.level);
  const queue = useMemo(() => buildQueue(level), [level]);
  const [index, setIndex] = useState(0);
  const item = queue[index % queue.length];

  const pos = (index % queue.length) + 1;
  return (
    <CuScreen
      eyebrow={t('sentenceEyebrow')}
      title={t('sentenceTitle')}
      back={
        <Link to="/luyen-tap" className="quiet detail-back">
          {t('practiceLink')}
        </Link>
      }
    >
      <p className="caption">{t('sentenceIntro', { i: pos, n: queue.length })}</p>
      <div className="meter" role="progressbar" aria-label={t('sessionProgress')} aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={pos}>
        <i style={{ width: `${(pos / queue.length) * 100}%` }} />
      </div>
      {/* key: đổi câu thì dựng lại bài, xóa trạng thái câu trước */}
      <Exercise key={`${item.id}-${index}`} item={item} seed={index + 7} onNext={() => setIndex((i) => i + 1)} />
    </CuScreen>
  );
}
