import { lazy, Suspense, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { haptic, playSfx } from '@vietlearning/shared/audio';
import { getCourse, isIntroUnit, testOutSupported } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { TEST_OUT_PASS } from '../path/pathModel';
import { unitVisible } from '../path/visibility';
import { SessionRunner } from '../session/SessionRunner';
import { useSessionPacks } from '../session/useSessionPacks';
import { Button, Card } from '@vietlearning/ui';
import { CuCast } from './Cast';
import { celebrateFinish, currentStreak } from '../motivation/celebration';
import { cardStack, fullWidth, LinkButton, MissingLesson, NeedsUpdate, Page } from './Page';

// GĐ4: thông báo huy hiệu mới — chunk lười riêng
const Motivation = lazy(() => import('../motivation/Motivation'));


/**
 * Kiểm tra để vượt unit /kiem-tra/:unitId — bộ câu cố định của unit, không làm lại câu sai,
 * đạt ≥ 80% thì mọi bài trong unit tính là xong. Chưa đạt: không phạt, bài vẫn mở.
 * (Không tái hiện A5 ở client: A5 thuộc Gateway; đây chỉ là ngưỡng đạt trên bộ câu cố định.)
 */
export function TestOutScreen() {
  const { unitId = '' } = useParams();
  return <TestOutBody key={unitId} unitId={unitId} />;
}

function TestOutBody({ unitId }: { unitId: string }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const navigate = useNavigate();
  const unit = getCourse().units.find((u) => u.id === unitId);
  const visible = Boolean(unit && unitVisible(unit));
  const intro = Boolean(unit && isIntroUnit(unit));
  const [phase, setPhase] = useState<'intro' | 'run' | { pct: number; passed: boolean; xp: number }>('intro');
  const [attempt, setAttempt] = useState(0);

  useSessionPacks(visible ? unitId : undefined, intro ? 'north' : undefined);

  // Bộ kiểm tra cần bản app mới hơn: không truyền `unit.testOut` vào SessionRunner
  if (unit && !testOutSupported(unit.id)) return <NeedsUpdate />;
  if (!unit || !visible) return <MissingLesson />;
  const title = en ? unit.titleEn : unit.title;
  const pass = Math.round(TEST_OUT_PASS * 100);

  if (phase === 'run') {
    return (
      <Page>
        <SessionRunner
          key={attempt}
          refs={unit.testOut}
          toneVoice={intro ? 'north' : undefined}
          seedKey={`${unit.id}-test-${attempt}`}
          maxRetries={0}
          title={title}
          onClose={() => navigate('/')}
          onFinish={(o) => {
            const passed = o.total > 0 && o.accuracy >= TEST_OUT_PASS;
            const streakBefore = currentStreak();
            const xp = passed ? progressStore.getState().passTestOut(unit.id) : 0;
            if (passed) celebrateFinish(streakBefore);
            else {
              playSfx('sai');
              haptic('loi');
            }
            setPhase({ pct: Math.round(o.accuracy * 100), passed, xp });
          }}
        />
      </Page>
    );
  }

  return (
    <Page>
      <header className="flex flex-col gap-2 border-b-2 border-line pb-4">
        <h1 className="m-0 text-[26px] font-black leading-tight tracking-tight text-heading">{t('testOutTitle', { unit: title })}</h1>
        <p className="m-0 text-[15px] text-ink-soft">{t('testOutIntro', { n: unit.testOut.length, pct: pass })}</p>
      </header>
      {typeof phase === 'object' && (
        <Card role="status" elevated style={{ ...cardStack, alignItems: 'center', textAlign: 'center' }}>
          <CuCast pose={phase.passed ? 'happy' : 'coach'} size={96} />
          <p className="m-0 text-lg font-bold text-heading">
            {phase.passed ? t('testOutPassed', { pct: phase.pct, xp: phase.xp }) : t('testOutFailed', { pct: phase.pct })}
          </p>
        </Card>
      )}
      {typeof phase === 'object' && phase.passed && (
        <Suspense fallback={null}>
          <Motivation part="notice" />
        </Suspense>
      )}
      {(phase === 'intro' || (typeof phase === 'object' && !phase.passed)) && (
        <Button
          style={fullWidth}
          onClick={() => {
            setAttempt((a) => a + 1);
            setPhase('run');
          }}
        >
          {phase === 'intro' ? t('testOutStart') : t('testOutAgain')}
        </Button>
      )}
      <LinkButton to="/" variant="secondary">
        {t('backToPath')}
      </LinkButton>
    </Page>
  );
}
