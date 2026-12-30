import { useEffect, useRef, useState } from 'react';
import { haptic, playSfx } from '@vietlearning/shared/audio';
import { Button, Card, Icon } from '@vietlearning/ui';
import { CU_CAST, CuFrame, CuIcon, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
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
import { CuCast } from './Cast';
import { cardStack, fullWidth, LinkButton, Page } from './Page';

const GRADES = [1, 3, 5] as const;

/** Ôn thẻ đến hạn (A4): xem mặt trước → lật → tự chấm Quên/Khó/Nhớ */
function CardReview({ cards, onClose }: { cards: SrsCard[]; onClose(): void }) {
  const t = useT();
  const [queue] = useState(cards);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [remembered, setRemembered] = useState(0);
  const [xp, setXp] = useState(0);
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
      <Card role="status" elevated style={{ ...cardStack, alignItems: 'center', textAlign: 'center' }}>
        <CuCast pose="happy" size={112} />
        <h2 ref={doneRef} tabIndex={-1} className="m-0 text-xl font-black text-heading">
          {t('reviewDone', { n: remembered, total: queue.length, xp })}
        </h2>
        <Button style={fullWidth} onClick={onClose}>
          {t('done')}
        </Button>
        <LinkButton to="/" variant="secondary">
          {t('backToPath')}
        </LinkButton>
      </Card>
    );
  }
  // Thẻ ghép câu lưu bản dịch tiếng Anh làm mặt trước.
  const lang = cur.itemRef.startsWith('sentence:') ? 'en-US' : 'vi-VN';
  // Thẻ Chính tả (kể cả thẻ cũ) lưu tiếng cần ghép ở mặt sau.
  const cue = cur.itemRef.startsWith('path:assemble:') ? cur.back : cur.front;
  return (
    <Card role="region" elevated style={cardStack} aria-labelledby="ct-card-front">
      <div className="flex flex-col gap-1">
        <p className="m-0 text-xs font-bold uppercase tracking-wide text-ink-muted">{t('cardOf', { i: i + 1, n: queue.length })}</p>
        <div
          className="h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-label={t('reviewProgress')}
          aria-valuemin={0}
          aria-valuemax={queue.length}
          aria-valuenow={i + 1}
        >
          <div className="h-full bg-accent" style={{ width: `${((i + 1) / queue.length) * 100}%` }} />
        </div>
      </div>
      <h2 ref={frontRef} tabIndex={-1} id="ct-card-front" lang={lang} className="m-0 break-words text-center text-2xl font-black text-heading">
        {cur.front}
      </h2>
      <Button variant="secondary" style={fullWidth} aria-label={t('listenCard')} onClick={() => getDeviceSpeech().speak(cue, { lang, rate: speechRate(0.85) }).catch(() => undefined)}>
        <Icon name="loa" size={22} />
      </Button>
      {!flipped ? (
        <Button style={fullWidth} onClick={() => setFlipped(true)}>
          {t('flip')}
        </Button>
      ) : (
        <>
          <p ref={backRef} tabIndex={-1} lang="vi" className="m-0 break-words rounded-xl bg-surface-2 p-3 text-center text-lg text-ink">
            {cur.back}
          </p>
          <div role="group" aria-label={t('gradeQ')} className="grid grid-cols-3 gap-2">
            {GRADES.map((q) => (
              <Button key={q} variant={q === 1 ? 'danger' : 'secondary'} onClick={() => grade(q)}>
                {t(`grade.${q}`)}
              </Button>
            ))}
          </div>
        </>
      )}
    </Card>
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
      <Page>
        <CardReview cards={mode.cards} onClose={back} />
      </Page>
    );
  }
  if (mode.kind === 'practice') {
    return (
      <Page>
        <SessionRunner
          review
          refs={mode.refs}
          seedKey={mode.seedKey}
          title={t('reviewTitle')}
          onClose={back}
          onFinish={(o) => {
            // xp = 0: mọi câu đều bị bỏ qua (loại bài đang tắt) => không cộng, không ăn mừng.
            const xp = lessonXp(o);
            if (xp) {
              const streakBefore = currentStreak();
              progressStore.getState().addXp(xp);
              celebrateFinish(streakBefore);
            }
            setMode({ kind: 'practiceDone', xp });
          }}
        />
      </Page>
    );
  }

  const due = dueCards(srs);
  const recent = mistakeRefs(mistakes);
  const weak = weakestTone(toneStats);
  const weakRef = weak ? PitchReferenceFlyweight.get(weak) : null;
  const weakName = weakRef ? (en ? weakRef.nameEn : weakRef.name).toLowerCase() : '';
  const nothingToReview = due.length === 0 && recent.length === 0 && !weak;
  const weakAvg = weak ? Math.round(toneStats[weak].sum / toneStats[weak].n) : 0;

  const hasSrs = Object.keys(srs).length > 0;
  const act = (label: string, onClick: () => void, quiet = false) => (
    <button type="button" className={quiet ? 'quiet' : 'cta'} onClick={onClick}>
      {label} {!quiet && <span aria-hidden="true">→</span>}
    </button>
  );

  return (
    <CuFrame zone="practice" eyebrow={t('reviewEyebrow')} title={t('reviewTitle')}>
      <Link to="/luyen-tap-chung" className="quiet detail-back">
        {t('practiceBack')}
      </Link>
      {mode.kind === 'practiceDone' && (
        <div role="status" className="banner">
          <CuCast pose={mode.xp ? 'happy' : 'coach'} size={48} />
          <p>{mode.xp ? t('practiceDone', { xp: mode.xp }) : t('reviewUnscored')}</p>
        </div>
      )}
      <section className="card route-mock" aria-labelledby="ct-review-hero">
        <header className="mock-hero" data-tour="review-intro">
          <div>
            <p className="eyebrow">{t('reviewEyebrow')}</p>
            <h2 id="ct-review-hero">{t('reviewHeroTitle')}</h2>
            <p>{t('reviewIntro')}</p>
          </div>
          <div className="mock-art" aria-hidden="true">
            <img className="cast" src={CU_CAST.elder} alt="" width={105} height={105} />
            <CuProp id="card-book" />
          </div>
        </header>

        {nothingToReview ? (
          <>
            <div role="status" className="mock-empty">
              <img className="cast" src={hasSrs ? CU_CAST.coach : CU_CAST.think} alt="" width={96} height={96} />
              <h2>{t(hasSrs ? 'reviewAllDoneTitle' : 'reviewEmptyTitle')}</h2>
              <p>{t(hasSrs ? 'reviewAllDoneBody' : 'reviewEmptyBody')}</p>
            </div>
            <div className="mock-actions" data-tour="review-cards">
              <Link to="/" className="cta">
                {t('backToPath')}
              </Link>
              <Link to="/phat-am" className="quiet">
                {t('toneLab')}
              </Link>
            </div>
          </>
        ) : (
          <>
            <section aria-labelledby="ct-due" className="mock-section">
              <div className="feature-tab">
                <CuIcon id="repeat" />
                <span>{t('kickDue')}</span>
              </div>
              <h2 id="ct-due">
                {t('dueTitle')} ({due.length})
              </h2>
              {due.length ? (
                <>
                  <div className="sample-deck">
                    <span>{t('cardOf', { i: 1, n: due.length })}</span>
                    <b lang="vi">{due[0].front}</b>
                  </div>
                  <div className="mock-actions" data-tour="review-cards">{act(t('dueStart', { n: due.length }), () => setMode({ kind: 'cards', cards: due }))}</div>
                </>
              ) : (
                <p>{t('dueEmpty')}</p>
              )}
            </section>

            <section aria-labelledby="ct-mistakes" className="mock-section">
              <div className="feature-tab">
                <CuIcon id="flag" />
                <span>{t('kickMistakes')}</span>
              </div>
              <h2 id="ct-mistakes">
                {t('mistakesTitle')} ({recent.length})
              </h2>
              {recent.length ? (
                <div className="mock-actions" data-tour="review-mistakes">{act(recent.length === 1 ? t('mistakesStartOne') : t('mistakesStart', { n: recent.length }), () => setMode({ kind: 'practice', refs: recent, seedKey: `mistakes-${mistakes.length}` }), true)}</div>
              ) : (
                <p>{t('mistakesEmpty')}</p>
              )}
            </section>

            <section aria-labelledby="ct-tone" className="mock-section">
              <div className="feature-tab">
                <CuIcon id="mic" />
                <span>{t('kickTone')}</span>
              </div>
              <h2 id="ct-tone" data-tour="review-tones">{t('toneTitle')}</h2>
              {weak ? (
                <>
                  <p>{t('toneWeak', { tone: weakName, avg: weakAvg })}</p>
                  <div className="mock-actions">{act(t('toneStart', { tone: weakName }), () => setMode({ kind: 'practice', refs: toneDrill(weak), seedKey: `tone-${weak}` }), true)}</div>
                </>
              ) : (
                <>
                  <p>{t('toneEmpty')}</p>
                  <div className="mock-actions">
                    <Link to="/phat-am" className="quiet">
                      {t('toneLab')}
                    </Link>
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </section>
    </CuFrame>
  );
}
