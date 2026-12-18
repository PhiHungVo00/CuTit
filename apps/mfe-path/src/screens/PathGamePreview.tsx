import { lazy, Suspense, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getCourse, isIntroUnit } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { dayKey, dueCards, learnerStore, useLearner, useUiLanguage } from '@vietlearning/state';
import { goalProgress, progressStore, streakWithFreezes, totalXp, useProgress } from '@vietlearning/state/progress';
import { CU_CAST, CuIcon, CuSprite } from '@vietlearning/ui/cu';
import { useT } from '../i18n';
import { lessonStatuses } from '../path/pathModel';
import { lessonHref } from '../path/lessonHref';
import { canTestOut, defaultVisible, questionCount, unitVisible } from '../path/visibility';
import { startGoalWatch, syncReminders } from '../motivation/reminders';
import { MissingLesson } from './Page';
import './path-game-preview.css';

const DialectCard = lazy(() => import('./DialectCard'));

function RegionalNotes({ ids }: { ids: readonly string[] }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const [expanded, setExpanded] = useState(false);
  return <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary className="game-small">{t('dialectCard')}</summary>
    {expanded && <>
      {ids.length > 0 && <Suspense fallback={<p aria-busy="true">…</p>}><DialectCard ids={ids} /></Suspense>}
      <Link to="/phuong-ngu">{en ? 'Explore all dialects' : 'Xem thêm phương ngữ'} <span aria-hidden="true">›</span></Link>
    </>}
  </details>;
}

const POS = [37, 59, 65, 41];
const DOOR = 'game-notebook';
const number = (n: number) => String(n).padStart(2, '0');

function KeyIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 11a5 5 0 1 0-3-3l-7 7v5h5v-3h3v-3z" /></svg>;
}

export default function PathGamePreview({ checkpoint }: { checkpoint?: ReactNode }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const activity = useLearner((s) => s.activity);
  const srs = useLearner((s) => s.srs);
  const lessons = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const dailyGoal = useProgress((s) => s.dailyGoal);
  const [open, setOpen] = useState<string>();
  const [freezeUsed, setFreezeUsed] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  useEffect(() => EventBus.getInstance().subscribe('content:updated', refresh), []);
  useEffect(() => {
    setFreezeUsed(progressStore.getState().settleFreezes(learnerStore.getState().activity));
    void syncReminders().catch(() => undefined);
    startGoalWatch();
  }, []);
  useEffect(() => {
    if (open) popover.current?.querySelector<HTMLElement>('a,button')?.focus({ preventScroll: true });
  }, [open]);
  const close = () => {
    setOpen(undefined);
    trigger.current?.focus({ preventScroll: true });
  };
  const toggle = (id: string, button: HTMLButtonElement) => {
    if (id === open) close();
    else {
      trigger.current = button;
      setOpen(id);
    }
  };
  const control = (id: string) => ({ 'aria-expanded': id === open, 'aria-controls': id === open ? id : undefined });
  const course = getCourse();
  // Hai chương A1 đầu tiên, kể cả bài cuối đã duyệt; không bật các bài nháp/không hỗ trợ để vẽ.
  const chapters = course.units.filter((unit) => !isIntroUnit(unit) && unitVisible(unit))
    .map((unit) => ({ unit, stops: unit.lessons.filter(defaultVisible) }))
    .filter(({ stops }) => stops.length > 0).slice(0, 2);
  const statuses = lessonStatuses({ ...course, units: chapters.map(({ unit }) => unit) }, lessons, testedOut);
  const activeChapter = Math.max(0, chapters.findIndex(({ stops }) => stops.some((lesson) => statuses[lesson.id] === 'next')));
  const activeUnit = chapters[activeChapter]?.unit;
  if (!activeUnit) return <><MissingLesson />{checkpoint}</>;
  const title = en ? activeUnit.titleEn : activeUnit.title;
  const gp = goalProgress(activity[dayKey(new Date())] ?? 0, dailyGoal);
  const streak = streakWithFreezes(activity, xpByDay, frozenDays);
  const due = dueCards(srs).length;
  const classLabel = en ? 'Chapter' : 'Chương';
  const after = en ? 'Not now' : 'Để sau';
  const pop = (id: string, name: string, children: ReactNode) =>
    open === id && <div ref={popover} id={id} className="game-pop" role="group" aria-label={name}>{children}</div>;

  return (
    <div className="ct-game" onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        close();
      }
    }}>
      <CuSprite />
      <header className="game-hud">
        <div className="game-hud-top">
          <div className="game-hud-copy">
            <span>{classLabel} {number(activeChapter + 1)}</span>
            <h1>{title}</h1>
          </div>
          <div className="game-notebook">
            <button type="button" className="game-small" {...control(DOOR)} onClick={(e) => toggle(DOOR, e.currentTarget)}>
              <CuIcon id="book" />{en ? 'Notebook' : 'Sổ tay'}
            </button>
            {pop(DOOR, en ? 'Notebook' : 'Sổ tay', <>
              <Link to="/xung-ho">{t('glossaryTitle')} <span aria-hidden="true">›</span></Link>
              <RegionalNotes ids={activeUnit?.dialectNotes ?? []} />
            </>)}
          </div>
        </div>
        <div className="game-stats">
          <span><span className="sr-only">{t('streakLabel')}: </span><CuIcon id="flag" />{streak} {t(streak === 1 ? 'streakWordOne' : 'streakWord')}</span>
          <span><span className="sr-only">{t('xpLabel')}: </span><CuIcon id="sparkle" />{t('xp', { n: totalXp(xpByDay) })}</span>
          <span className="game-goal" role="progressbar" aria-label={t('goalLabel')} aria-valuetext={t('goalToday', { m: gp.minutes, goal: dailyGoal })} aria-valuenow={Math.round(gp.ratio * 100)}>
            <span>{en ? 'Daily goal' : 'Mục tiêu ngày'}</span> {gp.minutes}/{dailyGoal} {en ? 'min' : 'phút'}
          </span>
        </div>
      </header>
      {freezeUsed > 0 && <p role="status" className="ct-note">{t('freezeUsed', { n: freezeUsed })}</p>}
      {chapters.map(({ unit, stops }, chapter) => {
        const done = stops.every((lesson) => statuses[lesson.id] === 'done');
        const chest = 'postcard-' + unit.id;
        const chapterTitle = en ? unit.titleEn : unit.title;
        return <section key={unit.id} className="game-chapter" aria-labelledby={'game-chapter-' + unit.id}>
          <h2 className={chapter ? 'game-divider' : 'sr-only'} id={'game-chapter-' + unit.id}>
            {classLabel} {number(chapter + 1)}{chapter ? ' · ' + chapterTitle : ''}
          </h2>
          <ol className="game-trail" role="list">
            {stops.map((lesson, i) => {
              const state = statuses[lesson.id];
              const ahead = state === 'open';
              const active = state === 'next';
              const x = POS[i % POS.length];
              const y = POS[(i + 1) % POS.length];
              const id = 'game-stop-' + lesson.id;
              const label = en ? lesson.titleEn : lesson.title;
              const count = questionCount(lesson.exercises);
              const status = active ? (en ? 'Start' : 'Bắt đầu') : state === 'done' ? t('lessonDone') : t('lessonOpen');
              return <li key={lesson.id} className="game-stop" data-state={state} data-lesson={lesson.id}>
                {i + 1 < stops.length && <svg viewBox="0 0 100 80" preserveAspectRatio="none" className="game-segment" aria-hidden="true"><path d={`M${x} 0 C${x} 48 ${y} 29 ${y} 80`} vectorEffect="non-scaling-stroke" /></svg>}
                {chapter === 0 && i === 1 && <img className="game-cast cast-left" src={CU_CAST.wave} alt="" width={108} height={132} decoding="async" />}
                {chapter === 0 && i === 2 && <img className="game-cast cast-right" src={CU_CAST.elder} alt="" width={108} height={132} decoding="async" />}
                <button className="game-node" type="button" style={{ left: x + '%' }} aria-label={state === 'done' ? label + ' · ' + status : `${i + 1}. ${label} · ${status}`}
                  aria-current={active ? 'step' : undefined} {...control(id)} onClick={(e) => toggle(id, e.currentTarget)}>
                  {state === 'done' ? <CuIcon id="checkmark" /> : <b>{i + 1}</b>}
                  {ahead && <CuIcon id="lock" className="game-lock" />}
                </button>
                {active && <span className="game-start" style={{ left: x + '%' }} aria-hidden="true">{status}</span>}
                {pop(id, label, <>
                  <strong>{label}</strong>
                  <p>{en ? `${count} ${count === 1 ? 'question' : 'questions'}` : `${count} câu`}</p>
                  {ahead && <p>{en ? 'Study this lesson early?' : 'Học trước bài này?'}</p>}
                  <div className="game-actions">
                    <Link className="game-cta" aria-describedby={ahead ? undefined : id + '-xp'} to={lessonHref(lesson)}>
                      {ahead ? (en ? 'Study anyway' : 'Vẫn học') : (en ? 'Study +10 XP' : 'Học +10 XP')}
                    </Link>
                    <button type="button" className="game-small" onClick={close}>{after}</button>
                  </div>
                  {!ahead && <small id={id + '-xp'}>{en ? 'Base XP before bonuses.' : 'XP cơ bản, chưa gồm thưởng.'}</small>}
                </>)}
              </li>;
            })}
          </ol>
          <div className="game-controls">
            <div className="game-chest">
              <button className="game-small" type="button" {...control(chest)} onClick={(e) => toggle(chest, e.currentTarget)}>
                <CuIcon id="stamp" />{en ? 'Postcard chest' : 'Rương bưu thiếp'}
              </button>
              {pop(chest, t('rewardTitle', { n: number(chapter + 1) }), <>
                <strong>{t('rewardTitle', { n: number(chapter + 1) })}</strong>
                <p>{t(done ? 'rewardReady' : 'rewardLocked')}</p>
                <button className="game-small" type="button" onClick={close}>{t('done')}</button>
              </>)}
            </div>
            {chapter === 0 && <Link to="/on-tap" className="game-small"><CuIcon id="repeat" />{en ? 'Review' : 'Ôn'} <b aria-hidden="true">{due}</b><span className="sr-only">{t('reviewCount', { n: due })}</span></Link>}
            {!done && canTestOut(unit) && <Link to={'/kiem-tra/' + unit.id} className="game-small"><KeyIcon />{en ? 'Jump here' : 'Nhảy tới đây'}</Link>}
          </div>
        </section>;
      })}
      {checkpoint}
    </div>
  );
}
