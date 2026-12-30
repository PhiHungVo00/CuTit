import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { answerFeedback, FeedbackMascot } from '@vietlearning/exercises';
import { haptic, playSfx } from '@vietlearning/shared/audio';
import { CuTit, Icon } from '@vietlearning/ui';
import { PracticeFrame } from '@vietlearning/ui/cu-practice';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-practice.css';
import { dueCards, learnerStore, useLearner } from '@vietlearning/state';
import { SlowListen, say as sayAt } from '../listen';
import { generateSession, type ChoiceDrill, type MatchDrill, type RepeatDrill } from './generateDrills';
import { useT } from '../i18n';

const BASE = 0.85;
const say = (text: string) => sayAt(text, BASE);

/** Kết quả một bài: quality 0–5 cho SM-2 */
type Done = (quality: number, correct: boolean, reviewBack: string) => void;

function ChoiceView({ drill, onDone }: { drill: ChoiceDrill; onDone: Done }) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (drill.speak) void say(drill.speak);
  }, [drill]);
  const correct = chosen === drill.answer;
  return (
    <div className="flex flex-col gap-3">
      {drill.speak && (
        <div className="replies">
          <button type="button" className="quiet" onClick={() => say(drill.speak!)}>
            <Icon name="loa" size={20} />
            {t('replay')}
          </button>
          <SlowListen text={drill.speak} base={BASE} className="quiet" />
        </div>
      )}
      <div className="choices" role="group" aria-label={t('choices')}>
        {drill.options.map((o, idx) => {
          const state = chosen === null ? 'idle' : o === drill.answer ? 'right' : o === chosen ? 'wrong' : 'idle';
          return (
            <button
              key={o}
              type="button"
              disabled={chosen !== null}
              onClick={() => {
                setChosen(o);
                answerFeedback(o === drill.answer);
              }}
              lang="vi"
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
        <div role="status" className={['feedback', correct ? '' : 'wrong'].join(' ')}>
          <div className={`reaction ${correct ? 'praise' : 'coach'}`}>
            <FeedbackMascot correct={correct} />
            <div>
              <strong>{correct ? t('right') : t('wrong', { answer: drill.answer })}</strong>
              <span>{drill.explanation}</span>
            </div>
          </div>
          <button type="button" className="cta urgent" onClick={() => onDone(correct ? 5 : 1, correct, drill.answer)}>
            {t('next')}
          </button>
        </div>
      )}
    </div>
  );
}

// Kept inside the lazy drill route, avoiding an extra CSS chunk while leaving other exercise controls unchanged.
const matchGrid: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 };
const matchChoice: CSSProperties = { minWidth: 0, justifyContent: 'space-between' };
const matchDone: CSSProperties = { ...matchChoice, opacity: 1, background: '#eef5eb', border: '2px solid #245e49', padding: '7px 12px', color: '#245e49', fontWeight: 700 };
const matchWord: CSSProperties = { background: 'none', border: 0, padding: 0, minWidth: 0, font: 'inherit', textAlign: 'left', overflowWrap: 'anywhere' };
const matchMark: CSSProperties = { flex: 'none', background: 'none', border: 0, padding: 0, minWidth: 0, color: '#245e49', fontSize: 18, lineHeight: 1 };

function MatchView({ drill, onDone }: { drill: MatchDrill; onDone: Done }) {
  const t = useT();
  const rights = useMemo(() => [...drill.pairs.map((p) => p.right)].sort((a, b) => a.localeCompare(b, 'vi')), [drill]);
  const [left, setLeft] = useState<string | null>(null);
  const [matched, setMatched] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const finished = matched.length === drill.pairs.length;

  const tryRight = (r: string) => {
    if (!left) return;
    const pair = drill.pairs.find((p) => p.left === left)!;
    if (pair.right === r) setMatched((m) => [...m, left]);
    else setMistakes((x) => x + 1);
    answerFeedback(pair.right === r);
    setLeft(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="caption">{t('matchHint')}</p>
      <div className="match-pairs" style={matchGrid}>
        <div className="choices" role="group" aria-label={t('north')}>
          {drill.pairs.map((p) => (
            <button
              key={p.left}
              type="button"
              aria-pressed={left === p.left}
              data-result={matched.includes(p.left) ? 'right' : undefined}
              disabled={matched.includes(p.left)}
              onClick={() => setLeft(p.left)}
              className="choice match-choice"
              style={matched.includes(p.left) ? matchDone : matchChoice}
              aria-label={matched.includes(p.left) ? t('matchedWord', { word: p.left }) : undefined}
            >
              <span className="match-word" style={matchWord}>{p.left}</span>
              {matched.includes(p.left) && <span className="match-mark" aria-hidden="true" style={matchMark}>✓</span>}
            </button>
          ))}
        </div>
        <div className="choices" role="group" aria-label={t('south')}>
          {rights.map((r) => {
            const done = drill.pairs.some((p) => p.right === r && matched.includes(p.left));
            return (
              <button key={r} type="button" disabled={done || !left} data-result={done ? 'right' : undefined} onClick={() => tryRight(r)} className="choice match-choice" style={done ? matchDone : matchChoice}
                aria-label={done ? t('matchedWord', { word: r }) : undefined}>
                <span className="match-word" style={matchWord}>{r}</span>
                {done && <span className="match-mark" aria-hidden="true" style={matchMark}>✓</span>}
              </button>
            );
          })}
        </div>
      </div>
      {mistakes > 0 && <div className="feedback wrong">{t('matchMistakes', { n: mistakes })}</div>}
      {finished && (
        <button type="button" className="cta urgent" onClick={() => onDone(mistakes === 0 ? 5 : mistakes === 1 ? 3 : 1, mistakes === 0, drill.pairs.map((p) => `${p.left} = ${p.right}`).join(', '))}>
          {t('next')}
        </button>
      )}
    </div>
  );
}

function RepeatView({ drill, onDone }: { drill: RepeatDrill; onDone: Done }) {
  const t = useT();
  const rate = (quality: number, correct: boolean) => {
    answerFeedback(correct);
    onDone(quality, correct, drill.text);
  };
  return (
    <div className="flex flex-col gap-3">
      <p lang="vi" className="phrase" style={{ font: '800 22px/1.2 var(--display)' }}>
        “{drill.text}”
      </p>
      <p className="caption">{drill.translation}</p>
      <div className="replies">
        <button type="button" className="quiet" onClick={() => say(drill.text)}>
          <Icon name="loa" size={20} />
          {t('playSample')}
        </button>
        <SlowListen text={drill.text} base={BASE} className="quiet" />
      </div>
      <p className="caption">{t('repeatHint')}</p>
      <div className="replies" role="group" aria-label={t('selfRate')}>
        <button type="button" className="quiet" onClick={() => rate(2, false)}>
          {t('hard')}
        </button>
        <button type="button" className="quiet" onClick={() => rate(4, true)}>
          {t('ok')}
        </button>
        <button type="button" className="cta" onClick={() => rate(5, true)}>
          {t('easy')}
        </button>
      </div>
    </div>
  );
}

/**
 * Màn hình M5: phiên 8 bài thích ứng (5 dạng). Bài sinh theo mẫu từ kho nội dung (chạy offline);
 * sai => thành thẻ ôn SM-2 và quay lại ở phiên sau.
 */
export function DrillScreen() {
  const t = useT();
  const level = useLearner((s) => s.profile.level);
  const recordAttempt = useLearner((s) => s.recordAttempt);
  const addCard = useLearner((s) => s.addCard);
  const reviewCard = useLearner((s) => s.reviewCard);
  const addStudyTime = useLearner((s) => s.addStudyTime);
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [startedAt] = useState(() => Date.now());

  const session = useMemo(() => {
    const dueKeys = dueCards(learnerStore.getState().srs)
      .filter((c) => c.itemRef.startsWith('drill:'))
      .map((c) => c.itemRef.slice('drill:'.length));
    return generateSession({ level, seed, dueKeys });
  }, [level, seed]);

  const drill = session[index];
  const finished = index >= session.length;

  useEffect(() => {
    if (finished) {
      addStudyTime((Date.now() - startedAt) / 1000);
      playSfx('hoan-thanh');
      haptic('thanh-cong');
    }
  }, [finished, addStudyTime, startedAt]);

  const onDone: Done = (quality, correct, back) => {
    const ref = `drill:${drill.key}`;
    recordAttempt('drill', correct);
    if (!correct) addCard({ itemRef: ref, front: drill.prompt, back, source: 'drill' });
    if (learnerStore.getState().srs[ref]) reviewCard(ref, quality);
    if (correct) setScore((s) => s + 1);
    setIndex((i) => i + 1);
  };

  const shown = Math.min(index, session.length);
  return (
    <PracticeFrame eyebrow={t('drillEyebrow')} title={t('drillTitle')}>
      <Link to="/luyen-tap-chung" className="quiet detail-back" style={{ marginBlockEnd: 8 }}>
        {t('practiceLink')}
      </Link>
      {!finished && drill && (
        <section key={`${seed}-${index}`} aria-labelledby="ct-drill-q" className="card q-card">
          <div className="q-top">
            <div className="meter" role="progressbar" aria-label={t('sessionProgress')} aria-valuemin={0} aria-valuemax={session.length} aria-valuenow={shown}>
              <i className="gain" style={{ width: `${(shown / session.length) * 100}%` }} />
            </div>
            <span>
              {index + 1} / {session.length}
            </span>
          </div>
          <p className="eyebrow">{t('itemOf', { type: t(`type.${drill.type}`), i: index + 1, n: session.length })}</p>
          <h2 id="ct-drill-q" className="question">
            {drill.prompt}
          </h2>
          {(drill.type === 'quiz' || drill.type === 'fill' || drill.type === 'listen') && <ChoiceView drill={drill} onDone={onDone} />}
          {drill.type === 'match' && <MatchView drill={drill} onDone={onDone} />}
          {drill.type === 'repeat' && <RepeatView drill={drill} onDone={onDone} />}
        </section>
      )}

      {finished && (
        <section role="status" className="card celebrate">
          <CuTit mood="an-mung" size={103} />
          <h2>{t('sessionDone', { score, n: session.length })}</h2>
          <p>{t('sessionDoneHint')}</p>
          <div className="thumb-bar">
            <button
              type="button"
              className="cta urgent"
              onClick={() => {
                setSeed((s) => s + 1);
                setIndex(0);
                setScore(0);
              }}
            >
              {t('newSession')}
            </button>
          </div>
        </section>
      )}
    </PracticeFrame>
  );
}
