import { useEffect, useRef, useState, type ReactNode } from 'react';
import { haptic, playSfx } from '@vietlearning/shared/audio';
import { CuTit, EmptyState, Icon } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { PracticeFrame } from '@vietlearning/ui/cu-practice';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-practice.css';
import { Link } from 'react-router-dom';
import { PitchReferenceFlyweight, type ExerciseRef } from '@vietlearning/content';
import { getDeviceSpeech } from '@vietlearning/native';
import { dueCards, learnerStore, speechRate, useLearner, useUiLanguage, type SrsCard } from '@vietlearning/state';
import { lessonXp, progressStore, reviewXp, useProgress } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { weakestTone } from '../path/pathModel';
import { mistakeRefs, toneDrill } from '../review/reviewModel';
import { SessionRunner } from '../session/SessionRunner';
import { celebrateFinish, currentStreak } from '../motivation/celebration';
import { LinkButton } from './Page';

const GRADES = [1, 3, 5] as const;

/** Ôn thẻ đến hạn (A4): xem mặt trước → lật → tự chấm Quên/Khó/Nhớ */
function CardReview({ cards, onClose }: { cards: SrsCard[]; onClose(): void }) {
  const t = useT();
  const [queue] = useState(cards);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [remembered, setRemembered] = useState(0);
  const [xp, setXp] = useState<number | null>(null);
  const cur = queue[i];
  const frontRef = useRef<HTMLHeadingElement>(null);
  const backRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!cur) doneRef.current?.focus();
    else if (flipped) backRef.current?.focus();
    else frontRef.current?.focus();
  }, [cur, flipped]);

  const grade = (q: number) => {
    learnerStore.getState().reviewCard(cur.itemRef, q);
    const n = remembered + (q >= 3 ? 1 : 0);
    // tự chấm: nhớ => âm đúng, quên => âm sai (câu cuối nhường tiếng hoàn thành bên dưới)
    const last = i + 1 >= queue.length;
    if (!last) {
      playSfx(q >= 3 ? 'dung' : 'sai');
      haptic(q >= 3 ? 'thanh-cong' : 'loi');
    }
    setRemembered(n);
    setFlipped(false);
    if (last) {
      const gained = reviewXp(n);
      const streakBefore = currentStreak();
      progressStore.getState().addXp(gained);
      celebrateFinish(streakBefore);
      setXp(gained);
    }
    setI(i + 1);
  };

  if (!cur) {
    return (
      <section role="status" className="card celebrate">
        <CuTit mood="an-mung" size={103} />
        <h2 ref={doneRef} tabIndex={-1}>
          {t('reviewDone', { n: remembered, total: queue.length, xp: xp ?? 0 })}
        </h2>
        <div className="thumb-bar">
          <button type="button" className="cta urgent" onClick={onClose}>
            {t('done')}
          </button>
          <Link to="/" className="quiet">
            {t('backToPath')}
          </Link>
        </div>
      </section>
    );
  }
  return (
    <section role="region" className="card q-card" aria-labelledby="ct-card-front">
      <div className="q-top">
        <div className="meter" role="progressbar" aria-label={t('reviewProgress')} aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={i + 1}>
          <i className="gain" style={{ width: `${((i + 1) / queue.length) * 100}%` }} />
        </div>
        <span>{t('cardOf', { i: i + 1, n: queue.length })}</span>
      </div>
      <h2 ref={frontRef} tabIndex={-1} id="ct-card-front" lang="vi" className="question">
        {cur.front}
      </h2>
      <div className="replies">
        <button type="button" className="quiet" aria-label={t('listenCard')} onClick={() => getDeviceSpeech().speak(cur.front, { rate: speechRate(0.85) }).catch(() => undefined)}>
          <Icon name="loa" size={22} />
        </button>
      </div>
      {!flipped ? (
        <div className="thumb-bar">
          <button type="button" className="cta urgent" onClick={() => setFlipped(true)}>
            {t('flip')}
          </button>
        </div>
      ) : (
        <>
          <p ref={backRef} tabIndex={-1} lang="vi" className="phrase" style={{ font: '800 20px/1.2 var(--display)' }}>
            {cur.back}
          </p>
          <div role="group" aria-label={t('gradeQ')} className="replies">
            {GRADES.map((q) => (
              <button key={q} type="button" className={q === 5 ? 'cta' : 'quiet'} onClick={() => grade(q)}>
                {t(`grade.${q}`)}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

type Mode = { kind: 'menu' } | { kind: 'cards'; cards: SrsCard[] } | { kind: 'practice'; refs: ExerciseRef[]; seedKey: string } | { kind: 'practiceDone'; xp: number };

/** Khu Ôn tập /on-tap: thẻ SRS đến hạn, lỗi gần đây, thanh điệu yếu nhất. Mở tự do, không cần học xong bài nào. */
export function ReviewScreen() {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const srs = useLearner((s) => s.srs);
  const mistakes = useProgress((s) => s.mistakes);
  const toneStats = useProgress((s) => s.toneStats);
  const [mode, setMode] = useState<Mode>({ kind: 'menu' });
  const back = () => setMode({ kind: 'menu' });

  if (mode.kind === 'cards') {
    return (
      <Frame>
        <CardReview cards={mode.cards} onClose={back} />
      </Frame>
    );
  }
  if (mode.kind === 'practice') {
    return (
      <Frame>
        <SessionRunner
          refs={mode.refs}
          seedKey={mode.seedKey}
          title={t('reviewTitle')}
          onClose={back}
          onFinish={(o) => {
            const xp = lessonXp(o);
            const streakBefore = currentStreak();
            progressStore.getState().addXp(xp);
            celebrateFinish(streakBefore);
            setMode({ kind: 'practiceDone', xp });
          }}
        />
      </Frame>
    );
  }

  const due = dueCards(srs);
  const recent = mistakeRefs(mistakes);
  const weak = weakestTone(toneStats);
  const weakRef = weak ? PitchReferenceFlyweight.get(weak) : null;
  const weakName = weakRef ? (en ? weakRef.nameEn : weakRef.name).toLowerCase() : '';
  const nothingToReview = due.length === 0 && recent.length === 0 && !weak;
  const weakAvg = weak ? Math.round(toneStats[weak].sum / toneStats[weak].n) : 0;

  return (
    <Frame>
      <p className="caption">{t('reviewIntro')}</p>
      {mode.kind === 'practiceDone' && (
        <div role="status" className="feedback">
          <div className="reaction praise">
            <CuTit mood="an-mung" size={57} />
            <div>
              <strong>{t('practiceDone', { xp: mode.xp })}</strong>
            </div>
          </div>
        </div>
      )}

      {nothingToReview && (
        <EmptyState
          mood={Object.keys(srs).length > 0 ? 'khen' : 'ngu'}
          title={t(Object.keys(srs).length > 0 ? 'reviewAllDoneTitle' : 'reviewEmptyTitle')}
          body={t(Object.keys(srs).length > 0 ? 'reviewAllDoneBody' : 'reviewEmptyBody')}
          action={
            <>
              <LinkButton to="/">{t('backToPath')}</LinkButton>
              <LinkButton to="/phat-am" variant="secondary">
                {t('toneLab')}
              </LinkButton>
            </>
          }
        />
      )}

      {!nothingToReview && (
        <div className="grid">
          <article role="region" aria-labelledby="ct-due" className="feature card feature-leaf">
            <div className="feature-tab">
              <CuIcon id="repeat" />
              <span>{t('kickDue')}</span>
            </div>
            <h2 id="ct-due">
              {t('dueTitle')} ({due.length})
            </h2>
            {due.length ? (
              <button type="button" className="cta" onClick={() => setMode({ kind: 'cards', cards: due })}>
                {t('dueStart', { n: due.length })}
              </button>
            ) : (
              <p>{t('dueEmpty')}</p>
            )}
          </article>

          <article role="region" aria-labelledby="ct-mistakes" className="feature card feature-leaf">
            <div className="feature-tab">
              <CuIcon id="flag" />
              <span>{t('kickMistakes')}</span>
            </div>
            <h2 id="ct-mistakes">
              {t('mistakesTitle')} ({recent.length})
            </h2>
            {recent.length ? (
              <button type="button" className="quiet" onClick={() => setMode({ kind: 'practice', refs: recent, seedKey: `mistakes-${mistakes.length}` })}>
                {t('mistakesStart', { n: recent.length })}
              </button>
            ) : (
              <p>{t('mistakesEmpty')}</p>
            )}
          </article>

          <article role="region" aria-labelledby="ct-tone" className="feature card feature-leaf">
            <div className="feature-tab">
              <CuIcon id="mic" />
              <span>{t('kickTone')}</span>
            </div>
            <h2 id="ct-tone">{t('toneTitle')}</h2>
            {weak ? (
              <>
                <p>{t('toneWeak', { tone: weakName, avg: weakAvg })}</p>
                <button type="button" className="quiet" onClick={() => setMode({ kind: 'practice', refs: toneDrill(weak), seedKey: `tone-${weak}` })}>
                  {t('toneStart', { tone: weakName })}
                </button>
              </>
            ) : (
              <>
                <p>{t('toneEmpty')}</p>
                <Link to="/phat-am" className="text-btn">
                  {t('toneLab')} ↗
                </Link>
              </>
            )}
          </article>
        </div>
      )}
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <PracticeFrame eyebrow={t('reviewEyebrow')} title={t('reviewTitle')}>
      <Link to="/luyen-tap-chung" className="quiet detail-back">
        {t('practiceBack')}
      </Link>
      {children}
    </PracticeFrame>
  );
}
