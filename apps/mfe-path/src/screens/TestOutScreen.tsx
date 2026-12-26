import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { haptic, playSfx } from '@vietlearning/shared/audio';
import { getCourse, isIntroUnit, testOutSupported } from '@vietlearning/content';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { useT } from '../i18n';
import { TEST_OUT_PASS, testOutResult } from '../path/pathModel';
import { questionCount, unitVisible } from '../path/visibility';
import { SessionRunner } from '../session/SessionRunner';
import { hasSession } from '../session/savedSession';
import { useSessionPacks } from '../session/useSessionPacks';
import { Button, Card } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { CuCast } from './Cast';
import { EarnedMoment, finishTestOut, type Moment } from '../motivation/EarnedMoment';
import { cardStack, fullWidth, LinkButton, MissingLesson, NeedsUpdate, Page } from './Page';
import './test-out.css';

const pendingKind = (p: { pending: number; speak: number }) => (p.speak === 0 ? 'listen' : p.speak === p.pending ? 'speak' : 'both');

// GĐ4: thông báo huy hiệu mới — chunk lười riêng
const Motivation = lazy(() => import('../motivation/Motivation'));


/**
 * Kiểm tra để vượt unit /kiem-tra/:unitId — bộ câu cố định của unit, không làm lại câu sai,
 * cần trả lời đủ và đúng ≥ 80% để đi tiếp. Bài bỏ qua không tính đã học; chưa đạt không phạt.
 * (Không tái hiện A5 ở client: A5 thuộc Gateway; đây chỉ là ngưỡng đạt trên bộ câu cố định.)
 */
export function TestOutScreen() {
  const { unitId = '' } = useParams();
  return <TestOutBody key={unitId} unitId={unitId} />;
}

function TestOutBody({ unitId }: { unitId: string }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const dialect = useLearner((s) => s.preferences.dialect);
  const navigate = useNavigate();
  const unit = getCourse().units.find((u) => u.id === unitId);
  const count = unit ? questionCount(unit.testOut) : 0;
  const visible = Boolean(unit && count > 0 && unitVisible(unit));
  const intro = Boolean(unit && isIntroUnit(unit));
  const saveKey = `kiem-tra:${unitId}`;
  // Đang làm dở (thoát ra hoặc còn câu nghe để dành): vào lại là làm tiếp ngay đúng chỗ, không mở lại màn giới thiệu.
  const [phase, setPhase] = useState<'intro' | 'run' | { pending: number; speak: number } | { pct: number; complete: boolean; passed: boolean; xp: number; moment: Moment; off: boolean }>(
    () => (unit && visible && testOutSupported(unitId) && hasSession(saveKey, unit.testOut) ? 'run' : 'intro'));
  const [attempt, setAttempt] = useState(0);

  const supported = testOutSupported(unitId);
  useSessionPacks(visible && supported ? unitId : undefined, intro ? dialect : undefined);

  // Bộ kiểm tra cần bản app mới hơn: không truyền `unit.testOut` vào SessionRunner
  if (!unit || !visible) return <MissingLesson />;
  if (!supported) return <NeedsUpdate />;
  const title = en ? unit.titleEn : unit.title;
  const pass = Math.round(TEST_OUT_PASS * 100);

  if (phase === 'run') {
    return (
      <Page>
        <SessionRunner
          key={attempt}
          refs={unit.testOut}
          toneVoice={intro ? dialect : undefined}
          seedKey={`${unit.id}-test-${attempt}`}
          saveKey={saveKey}
          maxRetries={0}
          ranked={{ kind: 'test', target: unit.id }}
          title={title}
          onClose={() => navigate('/')}
          onFinish={(o) => {
            // Câu nghe/nói bỏ qua: không tính sai, cũng chưa có kết quả đạt/trượt; vào lại làm nốt.
            if (o.pending > 0) {
              setPhase({ pending: o.pending, speak: o.pendingSpeak });
              return;
            }
            // Câu bị bỏ (loại bài đã tắt trong Cài đặt, máy chủ chưa chấm được giọng) không tính vào đề, như Duolingo.
            const result = testOutResult(count - o.skipped, o);
            const reward = result.passed ? finishTestOut(unit.id) : { xp: 0, moment: null };
            if (!result.passed) {
              playSfx('sai');
              haptic('loi');
            }
            setPhase({ ...result, ...reward, off: count === o.skipped });
          }}
        />
      </Page>
    );
  }

  const start = () => {
    setAttempt((a) => a + 1);
    setPhase('run');
  };
  const heading = t('testOutTitle', { unit: title });
  if (phase === 'intro') {
    return (
      <Page>
        <div className="ct-exam">
          <header>
            <div className="ct-exam-scene" aria-hidden="true">
              <CuIcon id="home-scene" viewBox="0 0 260 168" />
              <CuCast pose="coach" size={120} />
            </div>
            <h1 aria-label={heading}>
              <span>{t('testOutKicker')}</span>
              {title}
            </h1>
          </header>
          <div>
            <dl>
              <div><dt>{t('testOutCount')}</dt><dd>{count}</dd></div>
              <div><dt>{t('testOutPass')}</dt><dd>{pass}%</dd></div>
            </dl>
            <p>{t('testOutRules')}</p>
            <Button style={fullWidth} onClick={start}>
              <CuIcon id="play" viewBox="0 0 24 24" />
              {t('testOutStart')}
            </Button>
            <Link to="/">{t('backToPath')}</Link>
          </div>
        </div>
      </Page>
    );
  }

  if ('pending' in phase) {
    return (
      <Page>
        <header className="flex flex-col gap-2 border-b-2 border-line pb-4">
          <h1 className="m-0 text-[26px] font-black leading-tight tracking-tight text-heading">{heading}</h1>
        </header>
        <Card role="status" elevated style={{ ...cardStack, alignItems: 'center', textAlign: 'center' }}>
          <CuCast pose="coach" size={96} />
          <p className="m-0 text-lg font-bold text-heading">{t('testOutPending', { n: phase.pending, what: t(`pendingWhat.${pendingKind(phase)}`), can: t(`pendingCan.${pendingKind(phase)}`) })}</p>
          <p className="m-0 text-sm text-ink-soft">
            {t('pendingSettings')} <Link to="/cai-dat/hoc" className="font-bold underline">{t('pendingSettingsLink')}</Link>
          </p>
        </Card>
        <Button style={fullWidth} onClick={start}>{t('pendingResume')}</Button>
        <LinkButton to="/" variant="secondary">
          {t('pendingLater')}
        </LinkButton>
      </Page>
    );
  }

  return (
    <Page>
      <header className="flex flex-col gap-2 border-b-2 border-line pb-4">
        <h1 className="m-0 text-[26px] font-black leading-tight tracking-tight text-heading">{heading}</h1>
        <p className="m-0 text-[15px] text-ink-soft">{t('testOutIntro', { n: count, pct: pass })}</p>
      </header>
      <Card role="status" elevated style={{ ...cardStack, alignItems: 'center', textAlign: 'center' }}>
        <CuCast pose={phase.passed ? 'happy' : 'coach'} size={96} />
        <p className="m-0 text-lg font-bold text-heading">
          {phase.off ? t('testOutOff') : !phase.complete ? t('testOutIncomplete') : phase.passed
            ? phase.xp > 0 ? t('testOutPassed', { pct: phase.pct, xp: phase.xp }) : t('testOutRepeatPassed', { pct: phase.pct })
            : t('testOutFailed', { pct: phase.pct })}
        </p>
        {phase.off && <Link to="/cai-dat/hoc" className="font-bold underline">{t('pendingSettingsLink')}</Link>}
      </Card>
      <EarnedMoment moment={phase.moment} />
      {phase.passed ? (
        <Suspense fallback={null}>
          <Motivation part="notice" />
        </Suspense>
      ) : (
        <Button style={fullWidth} onClick={start}>{t('testOutAgain')}</Button>
      )}
      <LinkButton to="/" variant="secondary">
        {t('backToPath')}
      </LinkButton>
    </Page>
  );
}
