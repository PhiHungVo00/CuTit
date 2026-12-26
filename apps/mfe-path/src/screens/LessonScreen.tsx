import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { getCourse, dialogueForUnit, findLesson, findWord, isIntroUnit, lessonSupported, packDialect, PitchReferenceFlyweight, type ToneId } from '@vietlearning/content';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { progressStore, useProgress } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { nextLesson } from '../path/pathModel';
import { lessonHref } from '../path/lessonHref';
import { defaultVisible, draftsEnabled, unitVisible } from '../path/visibility';
import { syncReminders } from '../motivation/reminders';
import { SessionRunner, type SessionOutcome } from '../session/SessionRunner';
import { withTeachCards } from '../session/teachCards';
import { useSessionPacks } from '../session/useSessionPacks';
import { LessonScene } from './Cast';
import { EarnedMoment, finishLesson, type Moment } from '../motivation/EarnedMoment';
import { MissingLesson, NeedsUpdate, Page } from './Page';
import './lesson.css';

// GĐ4: thông báo huy hiệu mới — chunk lười riêng
const Motivation = lazy(() => import('../motivation/Motivation'));
// Tình huống rẽ nhánh cuối unit: bộ chạy nạp lười, chỉ unit nào có tình huống mới tải
const LessonDialogue = lazy(() => import('./LessonDialogue'));

interface Finished extends SessionOutcome {
  xp: number;
  freezeEarned: boolean;
  moment: Moment;
}

/**
 * Phiên bài học /bai-hoc/:lessonId — 8–12 câu, câu sai quay lại cuối phiên, rồi màn tổng kết.
 * key theo id bài: từ tổng kết bấm “Học tiếp” sang bài khác thì dựng lại phiên mới (không giữ kết quả bài cũ).
 */
export function LessonScreen() {
  const { lessonId = '' } = useParams();
  return <LessonBody key={lessonId} lessonId={lessonId} />;
}

function LessonBody({ lessonId }: { lessonId: string }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const navigate = useNavigate();
  const found = findLesson(lessonId);
  const [result, setResult] = useState<Finished | null>(null);
  // Còn câu nghe để dành: chưa ghi bài xong; số lần “làm nốt” để dựng lại phiên từ bản đã lưu.
  const [paused, setPaused] = useState<{ pending: number; speak: number } | null>(null);
  const [round, setRound] = useState(0);
  const [summaryShown, setSummaryShown] = useState(false);
  const [questEpoch] = useState(() => progressStore.getState().questEpoch);
  const done = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  const dialect = useLearner((s) => s.preferences.dialect);
  const skipIntro = useLearner((s) => s.profile.skipIntro);
  const unitId = found && unitVisible(found.unit) ? found.unit.id : undefined;
  const audioDialect = found ? packDialect(found.unit, dialect) : dialect;
  useSessionPacks(unitId, audioDialect);

  // Bài cần bản app mới hơn: chặn cả URL đã lưu và link cũ, không dựng phiên (SessionRunner/buildItem không chạy)
  if (found && !lessonSupported(lessonId)) return <NeedsUpdate />;
  if (!found || !unitId) return <MissingLesson />;
  const { unit, lesson } = found;
  // Tình huống cuối unit: chỉ mở khi có kịch bản đã duyệt (hoặc nháp ở bản dev); không thì về lộ trình, không treo phiên rỗng
  if (lesson.roleplay && !defaultVisible(lesson)) return <Navigate replace to="/" />;
  const lessonTitle = en ? lesson.titleEn : lesson.title;
  const finish = (outcome: SessionOutcome, playSound = true) => {
    // pending = 0 mà total = 0 và có câu bị bỏ: chưa câu nào được chấm, cũng không tính là xong.
    // (total = 0 mà không bỏ câu nào là bài chỉ có thẻ dạy: vẫn xong.)
    if (outcome.pending > 0 || (!outcome.total && outcome.skipped)) {
      setPaused({ pending: outcome.pending, speak: outcome.pendingSpeak });
      return;
    }
    const quest = import.meta.env.VITE_DAILY_QUEST_PREVIEW === 'true' && unit.reviewed && !isIntroUnit(unit) && !lesson.roleplay
      ? { unit: unit.id, epoch: questEpoch } : undefined;
    setResult({ ...outcome, ...finishLesson(lessonId, outcome, playSound, quest) });
    void syncReminders().catch(() => undefined);
  };

  const dialogue = lesson.roleplay ? dialogueForUnit(unit.id, { includeUnreviewed: draftsEnabled() }) : undefined;
  if (lesson.roleplay && dialogue && (!result || !summaryShown)) {
    return (
      <Page>
        <Suspense fallback={null}>
          <LessonDialogue dialogue={dialogue} onDone={(outcome) => finish(outcome, false)} onSeeSummary={result ? () => setSummaryShown(true) : undefined} />
        </Suspense>
      </Page>
    );
  }

  if (paused) {
    return (
      <Page>
        <PendingCard
          lessonTitle={lessonTitle}
          pending={paused.pending}
          speak={paused.speak}
          onResume={() => {
            setPaused(null);
            setRound((r) => r + 1);
          }}
        />
      </Page>
    );
  }

  if (!result) {
    return (
      <Page>
        <header className="app-head">
          <div>
            <p className="eyebrow">{en ? unit.titleEn : unit.title}</p>
            <h1 id="view-title">{lessonTitle}</h1>
          </div>
          <LessonScene />
        </header>
        <SessionRunner
          key={`${lessonId}-${round}`}
          refs={withTeachCards(lesson)}
          toneVoice={isIntroUnit(unit) ? audioDialect : undefined}
          seedKey={lessonId}
          saveKey={`bai:${lessonId}`}
          ranked={{ kind: 'lesson', target: lessonId }}
          title={lessonTitle}
          onClose={() => navigate('/')}
          onFinish={finish}
        />
      </Page>
    );
  }

  const words = [...new Set(lesson.exercises.flatMap((r) => (r.type === 'meaning' || r.type === 'listen' ? [findWord(r.word)?.vi ?? ''] : [])).filter(Boolean))];
  const course = getCourse();
  const next = nextLesson({ ...course, units: course.units.filter((entry) => unitVisible(entry)) }, done, testedOut, defaultVisible, skipIntro);
  const nextUnit = next && findLesson(next.id)?.unit;
  const showNext = next && next.id !== lessonId && !done[next.id] && !(nextUnit && testedOut[nextUnit.id]);
  const pct = Math.round(result.accuracy * 100);

  return (
    <Page>
      <SummaryCard result={result} lessonTitle={lessonTitle} pct={pct}>
        <EarnedMoment moment={result.moment} />
        <Suspense fallback={null}>
          <Motivation part="notice" />
        </Suspense>

        {words.length > 0 && (
          <section aria-labelledby="ct-sum-words" className="ct-sum-block">
            <h2 id="ct-sum-words" className="tray-label">{t('summaryWords')}</h2>
            <ul className="replies ct-sum-words">
              {words.map((w) => (
                <li key={w} lang="vi" className="pill">
                  {w}
                </li>
              ))}
            </ul>
          </section>
        )}
        {result.weakTones.length > 0 && (
          <section aria-labelledby="ct-sum-tones" className="ct-sum-block">
            <h2 id="ct-sum-tones" className="tray-label">{t('summaryTones')}</h2>
            <p>{result.weakTones.map((id) => (en ? PitchReferenceFlyweight.get(id as ToneId).nameEn : PitchReferenceFlyweight.get(id as ToneId).name)).join(' · ')}</p>
          </section>
        )}

        <div className="thumb-bar finish-bar">
          {showNext && (
            <Link to={lessonHref(next)} className="cta urgent">
              {t('nextLesson', { lesson: en ? next.titleEn : next.title })}
            </Link>
          )}
          <Link to="/" className={showNext ? 'quiet' : 'cta urgent'}>
            {t('backToPath')}
          </Link>
        </div>
        {!unit.reviewed && <p className="caption ct-sum-draft">{t('draftContent')}</p>}
      </SummaryCard>
    </Page>
  );
}

/** Bài chưa tính xong: còn câu nghe/nói để dành (như nút “Không nghe/nói được lúc này” của Duolingo), hoặc chưa câu nào được chấm (pending = 0). */
function PendingCard({ lessonTitle, pending, speak, onResume }: { lessonTitle: string; pending: number; speak: number; onResume(): void }) {
  const t = useT();
  const kind = speak === 0 ? 'listen' : speak === pending ? 'speak' : 'both';
  const what = t(`pendingWhat.${kind}`);
  return (
    <section role="status" aria-labelledby="ct-pending" className="q-card card game-finish">
      <div className="celebrate">
        <LessonScene pose="coach" />
        <h1 id="ct-pending" className="ct-sum-title">{pending ? t('pendingTitle', { n: pending, what }) : t('unscoredTitle')}</h1>
        <p>{pending ? t('pendingBody', { lesson: lessonTitle, n: pending, what, can: t(`pendingCan.${kind}`) }) : t('unscoredBody', { lesson: lessonTitle })}</p>
        <p className="caption">
          {pending ? t('pendingSettings') : null} <Link to="/cai-dat/hoc" className="ct-inline-link">{t('pendingSettingsLink')}</Link>
        </p>
      </div>
      <div className="thumb-bar finish-bar">
        {pending > 0 && <button type="button" className="cta urgent" onClick={onResume}>{t('pendingResume')}</button>}
        <Link to="/" className="quiet">{t(pending ? 'pendingLater' : 'backToPath')}</Link>
      </div>
    </section>
  );
}

/** Thẻ tổng kết: hiện ngay XP đã nhận; nếu chưa có câu đúng ngay lần đầu thì mời ôn lại. */
function SummaryCard({ result, lessonTitle, pct, children }: { result: Finished; lessonTitle: string; pct: number; children?: ReactNode }) {
  const t = useT();
  const mistakes = result.mistakes.length;
  return (
    <section role="status" aria-labelledby="ct-sum" className="q-card card game-finish">
      <div className="celebrate">
        <LessonScene pose={result.firstTryCorrect ? 'happy' : 'coach'} />
        <h1 id="ct-sum" className="ct-sum-title">
          {t('summaryTitle', { lesson: lessonTitle })}
        </h1>
        {result.firstTryCorrect >= 1 && <p>{t('summaryAccuracy', { pct })}</p>}
      </div>
      <p className="game-xp ticket">
        <strong className="ct-reward-xp">
          <span role="img" data-testid="xp-final" aria-label={t('summaryXp', { n: result.xp })}>
            +<span data-testid="xp-count">{result.xp}</span> XP
          </span>
        </strong>
      </p>
      <div className="ct-sum-notes">
        {result.skipped > 0 && <p className="caption">{t('summarySkipped', { n: result.skipped })}</p>}
        {result.freezeEarned && <p className="unlocked"><strong>{t('summaryFreeze')}</strong></p>}
        {mistakes > 0 && result.firstTryCorrect >= 1 && <p className="caption">{t('summaryMistakes')}</p>}
        {mistakes > 0 && result.firstTryCorrect < 1 && (
          <>
            <p className="unlocked"><strong>{t('summaryReview', { n: mistakes })}</strong></p>
            <Link to="/on-tap" className="quiet ct-sum-review">
              {t('summaryReviewBtn')}
            </Link>
          </>
        )}
      </div>
      {children}
    </section>
  );
}
