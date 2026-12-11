import { lazy, Suspense, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { COURSE, dialogueForUnit, findLesson, findWord, isIntroUnit, packDialect, PitchReferenceFlyweight, type ToneId } from '@vietlearning/content';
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
import { Card } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { celebrateFinish, currentStreak } from '../motivation/celebration';
import { useCountUp } from '../motivation/useCountUp';
import { cardStack, LinkButton, MissingLesson, Page } from './Page';
import './lesson.css';

// GĐ4: thông báo huy hiệu mới — chunk lười riêng
const Motivation = lazy(() => import('../motivation/Motivation'));
// Tình huống rẽ nhánh cuối unit: bộ chạy nạp lười, chỉ unit nào có tình huống mới tải
const LessonDialogue = lazy(() => import('./LessonDialogue'));

interface Finished extends SessionOutcome {
  xp: number;
  freezeEarned: boolean;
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
  const [summaryShown, setSummaryShown] = useState(false);
  const done = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  const dialect = useLearner((s) => s.preferences.dialect);
  const skipIntro = useLearner((s) => s.profile.skipIntro);
  const unitId = found && unitVisible(found.unit) ? found.unit.id : undefined;
  const audioDialect = found ? packDialect(found.unit, dialect) : dialect;
  useSessionPacks(unitId, audioDialect);

  if (!found || !unitId) return <MissingLesson />;
  const { unit, lesson } = found;
  // Tình huống cuối unit: chỉ mở khi có kịch bản đã duyệt (hoặc nháp ở bản dev); không thì về lộ trình, không treo phiên rỗng
  if (lesson.roleplay && !defaultVisible(lesson)) return <Navigate replace to="/" />;
  const lessonTitle = en ? lesson.titleEn : lesson.title;
  const finish = (outcome: SessionOutcome, playSound = true) => {
    const streakBefore = currentStreak();
    const reward = progressStore.getState().completeLesson(lessonId, { total: outcome.total, firstTryCorrect: outcome.firstTryCorrect });
    celebrateFinish(streakBefore, playSound);
    setResult({ ...outcome, ...reward });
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

  if (!result) {
    return (
      <Page>
        <header className="app-head">
          <div>
            <p className="eyebrow">{en ? unit.titleEn : unit.title}</p>
            <h1 id="view-title">{lessonTitle}</h1>
          </div>
        </header>
        <SessionRunner
          key={lessonId}
          refs={withTeachCards(lesson)}
          toneVoice={isIntroUnit(unit) ? 'north' : undefined}
          seedKey={lessonId}
          title={lessonTitle}
          onClose={() => navigate('/')}
          onFinish={finish}
        />
      </Page>
    );
  }

  const words = [...new Set(lesson.exercises.flatMap((r) => (r.type === 'meaning' || r.type === 'listen' ? [findWord(r.word)?.vi ?? ''] : [])).filter(Boolean))];
  const next = nextLesson({ ...COURSE, units: COURSE.units.filter((entry) => unitVisible(entry)) }, done, testedOut, defaultVisible, skipIntro);
  const nextIsSame = next.id === lessonId;
  const pct = Math.round(result.accuracy * 100);

  return (
    <Page>
      <SummaryCard result={result} lessonTitle={lessonTitle} pct={pct} />

      <Suspense fallback={null}>
        <Motivation part="notice" />
      </Suspense>

      {words.length > 0 && (
        <section aria-labelledby="ct-sum-words" className="flex flex-col gap-2">
          <h2 id="ct-sum-words" className="m-0 text-sm font-bold text-ink-soft">{t('summaryWords')}</h2>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {words.map((w) => (
              <li key={w} lang="vi" className="rounded-xl bg-surface-2 px-3 py-2 font-bold text-ink">
                {w}
              </li>
            ))}
          </ul>
        </section>
      )}
      {result.weakTones.length > 0 && (
        <section aria-labelledby="ct-sum-tones" className="flex flex-col gap-2">
          <h2 id="ct-sum-tones" className="m-0 text-sm font-bold text-ink-soft">{t('summaryTones')}</h2>
          <p className="m-0 text-ink">{result.weakTones.map((id) => (en ? PitchReferenceFlyweight.get(id as ToneId).nameEn : PitchReferenceFlyweight.get(id as ToneId).name)).join(' · ')}</p>
        </section>
      )}

      <div className="flex flex-col gap-2">
        {!nextIsSame && (
          <LinkButton to={lessonHref(next)}>{t('nextLesson', { lesson: en ? next.titleEn : next.title })}</LinkButton>
        )}
        <LinkButton to="/" variant={nextIsSame ? 'primary' : 'secondary'}>
          {t('backToPath')}
        </LinkButton>
        {!unit.reviewed && <p className="m-0 text-center text-xs italic text-ink-muted">{t('draftContent')}</p>}
      </div>
    </Page>
  );
}

/** Thẻ tổng kết: XP đếm 0→n (600ms); độ chính xác chỉ hiện khi có ≥ 1 câu đúng ngay lần đầu, không thì mời ôn lại */
function SummaryCard({ result, lessonTitle, pct }: { result: Finished; lessonTitle: string; pct: number }) {
  const t = useT();
  const xp = useCountUp(result.xp);
  const mistakes = result.mistakes.length;
  return (
    <Card role="status" aria-labelledby="ct-sum" elevated style={{ ...cardStack, alignItems: 'center', textAlign: 'center', borderTop: '4px solid var(--ct-accent)' }}>
      {/* Cu Tít vui của bộ nhân vật prototype (cùng bộ với Nhập vai, Tin nhắn); 380×421 => 120×133 */}
      <img className="cast" src={CU_CAST.happy} alt={t('summaryCutit')} width={120} height={133} />
      <h1 id="ct-sum" className="m-0 text-2xl text-heading">
        {t('summaryTitle', { lesson: lessonTitle })}
      </h1>
      <p className="ct-reward-xp m-0">
        <span role="img" data-testid="xp-final" aria-label={t('summaryXp', { n: result.xp })}>
          +<span data-testid="xp-count">{xp}</span> XP
        </span>
      </p>
      {result.firstTryCorrect >= 1 && <p className="m-0 text-[15px] text-ink">{t('summaryAccuracy', { pct })}</p>}
      {result.skipped > 0 && <p className="m-0 text-sm text-ink-soft">{t('summarySkipped', { n: result.skipped })}</p>}
      {result.freezeEarned && <p className="m-0 text-sm font-bold text-heading">{t('summaryFreeze')}</p>}
      {mistakes > 0 && result.firstTryCorrect >= 1 && <p className="m-0 text-sm text-ink-soft">{t('summaryMistakes')}</p>}
      {mistakes > 0 && result.firstTryCorrect < 1 && (
        <>
          <p className="m-0 text-[15px] font-bold text-ink">{t('summaryReview', { n: mistakes })}</p>
          <LinkButton to="/on-tap" variant="secondary">
            {t('summaryReviewBtn')}
          </LinkButton>
        </>
      )}
    </Card>
  );
}
