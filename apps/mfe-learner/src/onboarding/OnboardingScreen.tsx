import { useEffect, useRef, useState, type ButtonHTMLAttributes } from 'react';
import { useNavigate } from 'react-router-dom';
import { CEFR, cefrLabel, learnerStore, useLearner, type Dialect, type UiLanguage } from '@vietlearning/state';
import { CU_CAST, CuFrame } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-start.css';
import { ChoiceGroup } from '../common/ui';
import { useT } from '../i18n';
import { describePlacementError, newSessionId, placementNext, type PlacementFailure, type PlacementQuestion } from './placementClient';

const GOALS = ['daily', 'travel', 'work', 'family'] as const;
const GOALS_WITH_HINT = new Set<string>(['daily', 'work', 'family']);

/** Tên ngôn ngữ viết bằng chính ngôn ngữ đó: không dịch */
const MAIN_LANGS = [{ value: 'en', label: 'English' }];
/** Ngôn ngữ ít dùng: gập trong “Xem thêm ngôn ngữ” để bước 2 gọn (P1-5) */
const MORE_LANGS = [
  { value: 'ko', label: '한국어' },
  { value: 'ja', label: '日本語' },
  { value: 'zh', label: '中文' },
  { value: 'fr', label: 'Français' }
];

const UI_LANGS: { value: UiLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'vi', label: 'Tiếng Việt' }
];

const DIALECTS: Dialect[] = ['north', 'central', 'south'];
const levelKey = (n: number) => `level.${Math.min(6, Math.max(1, n))}` as 'level.1';

type Step =
  | { kind: 'goal' }
  | { kind: 'lang' }
  | { kind: 'dialect' }
  | { kind: 'beginner' }
  | { kind: 'level' }
  | { kind: 'quiz'; sessionId: string; question: PlacementQuestion | null; busy: boolean; error: PlacementFailure | null }
  | { kind: 'manual' }
  | { kind: 'result'; level: number; fromTest: boolean };

const STEP_NO: Record<Step['kind'], number> = { goal: 1, lang: 2, dialect: 3, beginner: 4, level: 5, quiz: 5, manual: 5, result: 5 };
const STEP_COUNT = STEP_NO.result;

/** Nút của màn Làm quen theo prototype: `cta` (chính) hoặc `quiet` (phụ), rộng hết thẻ */
function Btn({ kind = 'cta', ...rest }: { kind?: 'cta' | 'quiet' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`${kind} w-full min-h-12`} {...rest} />;
}

/** Màn hình M11: ngôn ngữ ứng dụng + mục tiêu, ngôn ngữ mẹ đẻ, phương ngữ, rồi xếp lớp (A5 ở Gateway) hoặc tự chọn trình độ. */
export function OnboardingScreen() {
  const navigate = useNavigate();
  const t = useT();
  const profile = useLearner((s) => s.profile);
  const uiLanguage = useLearner((s) => s.preferences.uiLanguage);
  const [goal, setGoal] = useState<string | null>(profile.goal);
  const [lang, setLang] = useState<string | null>(profile.onboarded ? profile.nativeLang : null);
  const [dialect, setDialect] = useState<Dialect | null>(profile.onboarded ? profile.dialect : null);
  const [manualLevel, setManualLevel] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'goal' });
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Chặn kết quả cũ đè lên khi người dùng đã rời bước làm bài */
  const quizToken = useRef(0);

  // Mỗi bước mới: đưa focus về tiêu đề bước (trình đọc màn hình đọc ngay nội dung mới)
  useEffect(() => {
    headingRef.current?.focus();
  }, [step.kind, step.kind === 'quiz' ? step.question?.id : null]);

  const runQuiz = async (sessionId: string, answer?: { questionId: string; choice: number }, current: PlacementQuestion | null = null) => {
    const token = ++quizToken.current;
    setStep({ kind: 'quiz', sessionId, question: current, busy: true, error: null });
    try {
      const next = await placementNext(sessionId, answer);
      if (token !== quizToken.current) return;
      if (next.finished) setStep({ kind: 'result', level: next.level, fromTest: true });
      else setStep({ kind: 'quiz', sessionId, question: next.question, busy: false, error: null });
    } catch (err) {
      if (token !== quizToken.current) return;
      setStep({ kind: 'quiz', sessionId, question: current, busy: false, error: await describePlacementError(err, t('sessionExpired')) });
    }
  };

  const leaveQuiz = (to: Step) => {
    quizToken.current++;
    setStep(to);
  };

  const finish = (level: number, skipIntro: boolean) => {
    learnerStore.getState().completeOnboarding({ level, goal, nativeLang: lang ?? 'other', dialect: dialect ?? 'north', skipIntro });
    navigate('/');
  };

  const back = () => {
    const prev: Partial<Record<Step['kind'], Step['kind']>> = { lang: 'goal', dialect: 'lang', beginner: 'dialect', level: 'beginner', quiz: 'level', manual: 'level', result: 'level' };
    const k = prev[step.kind];
    if (k) leaveQuiz({ kind: k } as Step);
  };

  const heading = (text: string, lang?: string) => (
    <h2 ref={headingRef} tabIndex={-1} lang={lang} className="outline-none">
      {text}
    </h2>
  );
  /** Đầu thẻ câu hỏi (như "Vé khởi hành" của prototype): nhãn bước + câu hỏi + Cu Tít nhỏ bên phải */
  const head = (text: string, cast: string = CU_CAST.think, lang?: string) => (
    <header className="inset-head start-head">
      <div>
        <p className="eyebrow">{t('stepOf', { n: STEP_NO[step.kind], total: STEP_COUNT })}</p>
        {heading(text, lang)}
      </div>
      <img className="cast" src={cast} alt="" width={56} height={64} />
    </header>
  );

  const questionText = (q: PlacementQuestion) => (uiLanguage === 'en' && q.promptEn ? q.promptEn : q.prompt);

  return (
    <CuFrame zone="trail" eyebrow={t('startEyebrow')} title={t('startTitle')}>
      <div className="step-bar">
        <div className="meter" role="progressbar" aria-label={t('stepsLabel')} aria-valuemin={1} aria-valuemax={STEP_COUNT} aria-valuenow={STEP_NO[step.kind]}>
          <i style={{ width: `${(STEP_NO[step.kind] / STEP_COUNT) * 100}%` }} />
        </div>
        <span>{t('stepOf', { n: STEP_NO[step.kind], total: STEP_COUNT })}</span>
      </div>

      {step.kind === 'goal' && (
        <section className="card with-mascot">
          <div>
            <p className="eyebrow">{t('startHeroEyebrow')}</p>
            <p className="hero-title">{t('startHeroTitle')}</p>
            <p>{t('startHeroText')}</p>
          </div>
          <img className="cast" src={CU_CAST.wave} alt="" width={96} height={110} />
        </section>
      )}

      <section className="card start-card stack" aria-live="polite">
        {step.kind === 'goal' && (
          <>
            <ChoiceGroup name="uilang" legend={t('uiLangLegend')} value={uiLanguage} options={UI_LANGS} onChange={(v) => learnerStore.getState().setPreferences({ uiLanguage: v })} />
            {head(t('goalQ'), CU_CAST.wave)}
            <ChoiceGroup
              name="goal"
              legend={t('goalLegend')}
              value={goal}
              options={GOALS.map((g) => ({ value: g, label: t(`goal.${g}`), hint: GOALS_WITH_HINT.has(g) ? t(`goal.${g}.hint` as 'goal.daily.hint') : undefined }))}
              onChange={setGoal}
            />
            <Btn disabled={!goal} onClick={() => setStep({ kind: 'lang' })}>
              {t('next')}
            </Btn>
          </>
        )}

        {step.kind === 'lang' && (
          <>
            {head(t('langQ'))}
            <p className="caption lead">{t('langWhy')}</p>
            <ChoiceGroup name="lang" legend={t('langLegend')} value={lang} options={MAIN_LANGS} onChange={setLang} />
            {/* Cùng name="lang" nên hai nhóm là một nhóm radio; đã chọn ngôn ngữ trong mục gập thì mở sẵn */}
            <details open={lang !== null && lang !== 'en'} className="start-more">
              <summary>{t('langMore')}</summary>
              <div className="stack">
                <ChoiceGroup name="lang" legend={t('langMoreLegend')} value={lang} options={[...MORE_LANGS, { value: 'other', label: t('langOther') }]} onChange={setLang} />
              </div>
            </details>
            <Btn disabled={!lang} onClick={() => setStep({ kind: 'dialect' })}>
              {t('next')}
            </Btn>
          </>
        )}

        {step.kind === 'dialect' && (
          <>
            {head(t('dialectQ'))}
            <p className="caption lead">{t('dialectLater')}</p>
            <ChoiceGroup
              name="dialect"
              legend={t('dialectLegend')}
              value={dialect}
              options={DIALECTS.map((d) => ({ value: d, label: t(`dialect.${d}`), hint: t(`dialect.${d}.hint`) }))}
              onChange={setDialect}
            />
            <Btn disabled={!dialect} onClick={() => setStep({ kind: 'beginner' })}>
              {t('next')}
            </Btn>
          </>
        )}

        {step.kind === 'beginner' && (
          <>
            {head(t('beginnerQ'))}
            <Btn onClick={() => finish(1, false)}>
              {t('beginnerYes')}
            </Btn>
            <Btn kind="quiet" onClick={() => setStep({ kind: 'level' })}>
              {t('beginnerSome')}
            </Btn>
          </>
        )}

        {step.kind === 'level' && (
          <>
            {head(t('levelQ'))}
            <Btn onClick={() => void runQuiz(newSessionId())}>
              {t('takeTest')}
            </Btn>
            <p className="caption">{t('testHint')}</p>
            <Btn kind="quiet" onClick={() => setStep({ kind: 'manual' })}>
              {t('pickLevel')}
            </Btn>
          </>
        )}

        {step.kind === 'quiz' && (
          <>
            <p className="eyebrow">
              {t('quizLabel')}
              {step.question ? t('quizProgress', { i: step.question.index, max: step.question.maxQuestions }) : ''}
            </p>
            {step.question ? heading(questionText(step.question), uiLanguage === 'en' && step.question.promptEn ? 'en' : 'vi') : !step.error && heading(t('preparing'))}
            {step.question && (
              <div className="stack" role="group" aria-label={t('choices')}>
                {step.question.options.map((o, i) => (
                  <button
                    key={o}
                    type="button"
                    className="quiet choice-btn"
                    lang="vi"
                    disabled={step.busy}
                    onClick={() => void runQuiz(step.sessionId, { questionId: step.question!.id, choice: i }, step.question)}
                  >
                    {o}
                  </button>
                ))}
              </div>
            )}
            {step.busy && (
              <p role="status" className="caption">
                {t('processing')}
              </p>
            )}
            {step.error && (
              <div role="alert" className="msg error stack">
                {heading(step.error.offline ? t('quizOffline') : t('errorTitle'))}
                <p>{step.error.message}</p>
                {step.question && (
                  // Gọi lại không kèm trả lời => Gateway gửi lại câu đang chờ (không mất tiến độ nếu câu trả lời chưa tới máy chủ)
                  <Btn onClick={() => void runQuiz(step.sessionId, undefined, step.question)}>
                    {t('retry')}
                  </Btn>
                )}
                <Btn kind="quiet" onClick={() => void runQuiz(newSessionId())}>
                  {t('restart')}
                </Btn>
                <Btn kind="quiet" onClick={() => leaveQuiz({ kind: 'manual' })}>
                  {t('pickLevelShort')}
                </Btn>
              </div>
            )}
          </>
        )}

        {step.kind === 'manual' && (
          <>
            {head(t('manualQ'))}
            <ChoiceGroup
              name="level"
              legend={t('cefrLegend')}
              value={manualLevel}
              options={CEFR.map((c, i) => ({ value: String(i + 1), label: c, hint: t(levelKey(i + 1)) }))}
              onChange={setManualLevel}
            />
            <Btn disabled={!manualLevel} onClick={() => setStep({ kind: 'result', level: Number(manualLevel), fromTest: false })}>
              {t('next')}
            </Btn>
          </>
        )}

        {step.kind === 'result' && (
          <div className="stack start-result">
            <img className="cast" src={CU_CAST.happy} alt="" width={120} height={138} />
            {heading(t('yourLevel', { level: cefrLabel(step.level) }))}
            <p className="caption lead">
              {t(levelKey(step.level))}. {step.fromTest ? t('fromTest') : ''}
              {t('adapts')}
            </p>
            <Btn onClick={() => finish(step.level, true)}>
              {t('startLearning')}
            </Btn>
          </div>
        )}
      </section>

      {step.kind !== 'goal' && (
        <Btn kind="quiet" onClick={back}>
          {t('back')}
        </Btn>
      )}
    </CuFrame>
  );
}
