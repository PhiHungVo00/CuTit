import { lazy, Suspense, useEffect, useReducer, useRef, useState, type ReactNode, type CSSProperties } from 'react';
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
import { PathVillageArt } from './PathVillageArt';
import './path-game-preview.css';

const DialectCard = lazy(() => import('./DialectCard'));

function RegionalNotes({ ids }: { ids: readonly string[] }) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const [expanded, setExpanded] = useState(false);
  return <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary className="game-small">{t('dialectCard')}</summary>
    {expanded && <>
      {ids.length > 0 && <Suspense fallback={<p aria-busy="true">…</p>}><DialectCard ids={ids} playIcon={<CuIcon id="play" className="game-sound" />} /></Suspense>}
      <Link to="/phuong-ngu">{en ? 'Explore all dialects' : 'Xem thêm phương ngữ'} <span aria-hidden="true">›</span></Link>
    </>}
  </details>;
}

const POS = [39, 64, 34, 61];
const FIRST = 142;
const STEP = 136;
const DOOR = 'game-notebook';
const number = (n: number) => String(n).padStart(2, '0');
const pointStyle = (x: number, y: number) => ({ '--point-x': x + '%', top: y } as CSSProperties);

type Point = readonly [x: number, y: number];

function trailPath(points: Point[]) {
  const [[x, y]] = points;
  return `M${x * 4.4} ${y}` + points.slice(1).map(([right, bottom], i) => {
    const [left, top] = points[i];
    const bend = (top + bottom) / 2;
    return `C${left * 4.4} ${bend} ${right * 4.4} ${bend} ${right * 4.4} ${bottom}`;
  }).join('');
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
  const stops = chapters.flatMap((chapter) => chapter.stops);
  const next = stops.find((lesson) => statuses[lesson.id] === 'next');
  const target = next ?? stops[stops.length - 1];
  if (!target) return <><MissingLesson />{checkpoint}</>;
  const activeChapter = chapters.find(({ stops }) => stops.includes(target));
  const gp = goalProgress(activity[dayKey(new Date())] ?? 0, dailyGoal);
  const goalPercent = Math.round(gp.ratio * 100);
  const streak = streakWithFreezes(activity, xpByDay, frozenDays);
  const due = dueCards(srs).length;
  const chapterLabel = en ? 'Chapter' : 'Chương';
  const after = en ? 'Not now' : 'Để sau';
  const title = en ? target.titleEn : target.title;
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
      <h1 className="sr-only">{t('pathTitle')}</h1>
      <header className="game-hud">
        <div className="game-stats">
          <span><span className="sr-only">{t('streakLabel')}: </span><CuIcon id="flag" />{streak} {t(streak === 1 ? 'streakWordOne' : 'streakWord')}</span>
          <span><span className="sr-only">{t('xpLabel')}: </span><CuIcon id="sparkle" />{t('xp', { n: totalXp(xpByDay) })}</span>
          <span className="game-goal" style={{ '--goal': goalPercent + '%' } as CSSProperties}
            role="progressbar" aria-label={t('goalLabel')} aria-valuetext={t('goalToday', { m: gp.minutes, goal: dailyGoal })} aria-valuenow={goalPercent}>
            <span aria-hidden="true">{gp.minutes}/{dailyGoal}</span>
          </span>
        </div>
        <div className="game-notebook">
          <button type="button" className="game-small" {...control(DOOR)} onClick={(e) => toggle(DOOR, e.currentTarget)}>
            <CuIcon id="book" />{en ? 'Notebook' : 'Sổ tay'}
          </button>
          {pop(DOOR, en ? 'Notebook' : 'Sổ tay', <>
            <Link to="/xung-ho">{t('glossaryTitle')} <span aria-hidden="true">›</span></Link>
            <RegionalNotes ids={activeChapter?.unit.dialectNotes ?? []} />
          </>)}
        </div>
      </header>
      {freezeUsed > 0 && <p role="status" className="ct-note">{t('freezeUsed', { n: freezeUsed })}</p>}

      {chapters.map(({ unit, stops }, chapter) => {
        const firstOpen = stops.findIndex((lesson) => statuses[lesson.id] !== 'done');
        const done = firstOpen < 0;
        const progress = stops.filter((lesson) => statuses[lesson.id] === 'done').length / stops.length;
        const chest = 'postcard-' + unit.id;
        const chestY = FIRST + STEP * stops.length;
        const height = chestY + 96;
        const points: Point[] = stops.map((_, i) => [POS[i % POS.length], FIRST + STEP * i]);
        const allPoints: Point[] = [[50, 0], ...points, [50, chestY], [50, height]];
        const traveled = done ? allPoints : allPoints.slice(0, firstOpen === 0 ? 1 : firstOpen + 2);
        const chapterTitle = en ? unit.titleEn : unit.title;
        const previous = chapters[chapter - 1];
        const canJump = previous && previous.stops.some((lesson) => statuses[lesson.id] !== 'done') && canTestOut(previous.unit);
        return <section key={unit.id} className="game-chapter" style={{ minHeight: height }} aria-labelledby={'game-chapter-' + unit.id}>
          <PathVillageArt market={chapter > 0} height={height} />
          <svg className="game-road" viewBox={`0 0 440 ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path className="game-road-edge" d={trailPath(allPoints)} vectorEffect="non-scaling-stroke" />
            <path d={trailPath(allPoints)} vectorEffect="non-scaling-stroke" />
            {traveled.length > 1 && <path className="game-road-walked" d={trailPath(traveled)} vectorEffect="non-scaling-stroke" />}
          </svg>
          <h2 className="game-sign" id={'game-chapter-' + unit.id}>
            <small>{chapterLabel} {number(chapter + 1)}</small>{chapterTitle}
          </h2>
          {canJump && <Link to={'/kiem-tra/' + previous.unit.id} className="game-jump">
            <CuIcon id="train-flag" />{en ? 'Jump here' : 'Nhảy tới đây'}
          </Link>}
          {chapter === 0 && <span className="game-cast game-elder" aria-hidden="true"><img src={CU_CAST.elder} alt="" width={72} height={100} /></span>}
          <ol className="game-trail" role="list">
            {stops.map((lesson, i) => {
              const state = statuses[lesson.id];
              const ahead = state === 'open';
              const active = state === 'next';
              const [x, y] = points[i];
              const id = 'game-stop-' + lesson.id;
              const label = en ? lesson.titleEn : lesson.title;
              const count = questionCount(lesson.exercises);
              const status = active ? (en ? 'Start' : 'Bắt đầu') : state === 'done' ? t('lessonDone') : t('lessonOpen');
              return <li key={lesson.id} className="game-stop" style={pointStyle(x, y)} data-state={state} data-lesson={lesson.id}>
                {active && <span className={'game-cast game-pal ' + (x < 50 ? 'game-cast-right' : 'game-cast-left')} aria-hidden="true">
                  <img src={CU_CAST.wave} alt="" width={88} height={114} />
                </span>}
                <button className="game-node" type="button"
                  aria-current={active ? 'step' : undefined} {...control(id)} onClick={(e) => toggle(id, e.currentTarget)}>
                  {state === 'done' ? <CuIcon id="checkmark" /> : active ? <CuIcon id="play" /> : <b>{i + 1}</b>}
                  {active && <>
                    <span className="game-ring" aria-hidden="true" style={{ '--goal': Math.round(progress * 100) + '%' } as CSSProperties} />
                    <span className="game-start">{status}</span>
                  </>}
                  <span className="game-plaque">{label}</span>
                  {!active && <span className="sr-only">{status}</span>}
                </button>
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
            <li className="game-stop game-chest" style={pointStyle(50, chestY)} data-ready={done || undefined}>
              <button className="game-node" type="button" {...control(chest)} onClick={(e) => toggle(chest, e.currentTarget)}>
                <CuIcon id="stamp" /><span className="game-plaque">{en ? 'Postcard chest' : 'Rương bưu thiếp'}</span>
              </button>
              {pop(chest, t('rewardTitle', { n: number(chapter + 1) }), <>
                <strong>{t('rewardTitle', { n: number(chapter + 1) })}</strong>
                <p>{t(done ? 'rewardReady' : 'rewardLocked')}</p>
                <button className="game-small" type="button" onClick={close}>{t('done')}</button>
              </>)}
            </li>
          </ol>
        </section>;
      })}

      <div className="game-dock">
        <Link to={lessonHref(target)} className="game-cta">
          <CuIcon id="play" />
          <span>{next ? (en ? 'Continue: ' : 'Học tiếp: ') : (en ? 'Replay: ' : 'Học lại: ')}{title}</span>
        </Link>
        {due > 0 && <Link to="/on-tap" className="game-review" aria-label={(en ? 'Review: ' : 'Ôn: ') + t('reviewCount', { n: due })}>
          <CuIcon id="repeat" /><span>{due}</span>
        </Link>}
      </div>
      {checkpoint}
    </div>
  );
}
