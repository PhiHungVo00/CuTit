import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { contentRevision, getSentenceItems, type SentenceBank } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { dueCards, learnerStore, useLearner } from '@vietlearning/state';
import { SlowListen, say } from '../listen';
import { answerFeedback, useSentenceBuilder } from '@vietlearning/exercises';
import { Icon, scrollExerciseFeedback } from '@vietlearning/ui';
import { CU_CAST, CuScreen } from '@vietlearning/ui/cu';
import { Link } from 'react-router-dom';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-practice.css';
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

const subscribeContent = (notify: () => void) => EventBus.getInstance().subscribe('content:updated', notify);

/** Hàng đợi: câu đến hạn ôn (SM-2) trước, rồi câu mới hợp trình độ (≤ level + 1) */
function buildQueue(level: number): SentenceBank[] {
  const items = getSentenceItems();
  const due = dueCards(learnerStore.getState().srs)
    .filter((c) => c.itemRef.startsWith('sentence:'))
    .map((c) => items.find((s) => `sentence:${s.id}` === c.itemRef))
    .filter((s): s is SentenceBank => Boolean(s));
  const fresh = items.filter((s) => s.level <= Math.max(1, level + 1) && !due.includes(s));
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
    if (b.result) scrollExerciseFeedback(feedbackRef.current);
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
  const total = item.tokens.length;
  const wrongText = b.result && !b.result.valid;

  return (
    <section className="card q-card sb-screen" role="region" aria-labelledby="ct-sb-prompt">
      <p className="eyebrow">{t('levelTag', { topic: en ? (TOPIC_EN[item.topic] ?? item.topic) : item.topic, level: item.level })}</p>
      <h2 id="ct-sb-prompt" data-tour="sentence-prompt" className="question">
        {item.translation}
      </h2>
      {!item.reviewed && <p className="caption">{t('unreviewed')}</p>}
      <div className="encounter" style={{ padding: '4px 8px', gap: 8, marginBlock: 4 }}>
        <div className="person">
          <img className="cast elder" src={CU_CAST.elder} alt="" width="43" height="46" style={{ width: 43, height: 46 }} decoding="async" />
        </div>
        <div>
          <p className="eyebrow">{t('elderName')}</p>
          <p>{t('elderLine')}</p>
        </div>
      </div>

      {/* Hàng câu đang ghép: chạm một từ để gỡ ra */}
      <h3 className="tray-label" style={{ marginTop: 8 }}>
        {t('yourSentence')}
        <span>{t('wordCount', { n: b.placed.length, total })}</span>
      </h3>
      <div aria-label={t('yourSentence')} role="group" className="phrase" data-tour="sentence-build" style={{ minHeight: 56, gap: 7, marginBottom: 6 }}>
        {b.placed.length === 0 && <p className="caption">{t('tapWords')}</p>}
        {b.placed.map((tokIdx, pos) => (
          <button key={tokIdx} type="button" onClick={() => b.remove(pos)} aria-label={t('remove', { word: item.tokens[tokIdx].text })} className="quiet word" data-result={wrongText && b.result?.misplaced.includes(pos) ? 'wrong' : undefined}>
            {item.tokens[tokIdx].text}
          </button>
        ))}
      </div>

      {/* Kho từ còn lại */}
      <p className="tray-label" style={{ marginTop: 8 }}>{t('wordBank')}</p>
      <div role="group" aria-label={t('wordBank')} className="replies phrase-bank" data-tour="sentence-words">
        {b.pool.map((tokIdx) => (
          <button key={tokIdx} type="button" disabled={b.placed.includes(tokIdx)} onClick={() => b.place(tokIdx)} className="quiet word">
            {item.tokens[tokIdx].text}
          </button>
        ))}
      </div>

      <div className="sb-dock" style={{ paddingTop: 4 }}>
        <div ref={feedbackRef} className="scroll-mb-[calc(80px+env(safe-area-inset-bottom))]">
          {b.result?.valid && (
            <div role="status" className="sb-result ok">
              <img className="cast" src={CU_CAST.happy} alt="" width="64" height="64" decoding="async" />
              <div>
                <strong>{t('correct', { sentence })}</strong>
                <span className="replies">
                  <button type="button" aria-label={t('listenSentence')} onClick={() => void say(sentence, 0.9)} className="quiet">
                    <Icon name="loa" size={20} />
                  </button>
                  <SlowListen text={sentence} base={0.9} className="quiet" />
                </span>
              </div>
            </div>
          )}
          {wrongText && b.result && (
            <div role="alert" className="sb-result bad">
              <img className="cast" src={CU_CAST.coach} alt="" width="64" height="64" decoding="async" />
              <div>
                <strong>{t('notYet')}</strong>
                <p>
                  {b.result.errors.join(' ')} {b.result.hint}
                </p>
                <button type="button" className="text-btn" onClick={onNext}>
                  {t('skip')}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="thumb-bar" style={{ display: 'flex', flexDirection: 'row-reverse', gap: 8, alignItems: 'stretch', paddingTop: 0 }}>
          {b.result?.valid ? (
            <button type="button" className="cta urgent" onClick={onNext}>
              {t('nextSentence')}
            </button>
          ) : (
            <button type="button" className="cta urgent" onClick={onCheck} disabled={!b.complete}>
              {t('check')}
            </button>
          )}
          <button type="button" className="quiet" onClick={b.undo} disabled={!b.canUndo || b.result?.valid} style={{ flex: '0 0 auto' }}>
            {t('undo')}
          </button>
        </div>
      </div>
    </section>
  );
}

/** Màn hình M8: ghép câu "đốt tre" — chạm để đặt từ, A8 chấm và giải thích lỗi trật tự. */
export function SentenceBuilderScreen() {
  const t = useT();
  const level = useLearner((s) => s.profile.level);
  const revision = useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const queue = useMemo(() => buildQueue(level), [level, revision]);
  const [index, setIndex] = useState(0);
  if (!queue.length) {
    return (
      <CuScreen eyebrow={t('sentenceEyebrow')} title={t('sentenceTitle')}>
        <Link to="/luyen-tap-chung" className="quiet detail-back" style={{ margin: 0 }}>
          {t('practiceLink')}
        </Link>
      </CuScreen>
    );
  }
  const item = queue[index % queue.length];

  const pos = (index % queue.length) + 1;
  return (
    <CuScreen
      eyebrow={t('sentenceEyebrow')}
      title={t('sentenceTitle')}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr)', gap: 12, alignItems: 'center', marginBottom: 8 }}>
        <Link to="/luyen-tap-chung" className="quiet detail-back" style={{ margin: 0 }}>
          {t('practiceLink')}
        </Link>
        <div>
          <p className="caption" style={{ margin: '0 0 5px' }}>{t('sentenceIntro', { i: pos, n: queue.length })}</p>
          <div className="meter" role="progressbar" aria-label={t('sessionProgress')} aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={pos}>
            <i style={{ width: `${(pos / queue.length) * 100}%` }} />
          </div>
        </div>
      </div>
      {/* key: đổi câu thì dựng lại bài, xóa trạng thái câu trước */}
      <Exercise key={`${item.id}-${index}`} item={item} seed={index + 7} onNext={() => setIndex((i) => i + 1)} />
    </CuScreen>
  );
}
