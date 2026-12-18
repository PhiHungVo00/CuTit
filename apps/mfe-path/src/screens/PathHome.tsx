import { lazy, Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getCourse, isIntroUnit, type Lesson, type Unit } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { dayKey, dueCards, learnerStore, useLearner, useUiLanguage } from '@vietlearning/state';
import { goalProgress, progressStore, streakWithFreezes, totalXp, useProgress } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { lessonStatuses, nextLesson, unitProgress } from '../path/pathModel';
import { lessonHref } from '../path/lessonHref';
import { canTestOut, defaultVisible, hasUnsupportedLessons, questionCount, unitVisible } from '../path/visibility';
import { startGoalWatch, syncReminders } from '../motivation/reminders';
import { CU_CAST, CuIcon, CuSprite } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import './path.css';

// Thẻ miền (GĐ2) chỉ tải khi người học mở
const DialectCard = lazy(() => import('./DialectCard'));
// GĐ4: huy hiệu + tổng kết tuần (một chunk lười, cùng module)
const Motivation = lazy(() => import('../motivation/Motivation'));
const EarlyLessonDialog = lazy(() => import('./EarlyLessonDialog'));
const PathInfo = lazy(() => import('./PathInfo'));

/**
 * Phần lộ trình của trang chủ (Host đặt dưới tiêu đề app, tải lazy):
 * một nút chính “Học tiếp”, lối riêng vào Ôn tập, chuỗi ngày/XP/mục tiêu, lịch tuần, bản đồ unit.
 */
export function PathHome({ showPlacement = false }: { showPlacement?: boolean } = {}) {
  const t = useT();
  const { hash, search, state } = useLocation();
  const navigate = useNavigate();
  const infoHash = /^#ct-(week-sum|goal|reminder)$/.test(hash) ? hash : '';
  const en = useUiLanguage() === 'en';
  const activity = useLearner((s) => s.activity);
  const srs = useLearner((s) => s.srs);
  const lessons = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const goal = useProgress((s) => s.dailyGoal);
  const skipIntro = useLearner((s) => s.profile.skipIntro);
  const [freezeUsed, setFreezeUsed] = useState(0);
  const [info, setInfo] = useState<{ kind: 'dialect' | 'badges'; trigger: HTMLButtonElement } | null>(null);
  const badgesButton = useRef<HTMLButtonElement>(null);
  const [openUnits, setOpenUnits] = useState<Record<string, boolean>>({});
  const [early, setEarly] = useState<{ lesson: Lesson; trigger: HTMLButtonElement } | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setHeadSlot(document.getElementById('path-head-slot')), []);
  // Gói nội dung mới được áp dụng (host-shell phát `content:updated`): vẽ lại lộ trình theo nguồn mới
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => EventBus.getInstance().subscribe('content:updated', refresh), []);

  // Mở lộ trình: tiêu đóng băng cho ngày vừa lỡ (an toàn khi gọi nhiều lần)
  useEffect(() => {
    setFreezeUsed(progressStore.getState().settleFreezes(learnerStore.getState().activity));
    // Mở app: đặt lại lịch nhắc (bỏ mốc hôm nay nếu đã đạt mục tiêu); web thì không làm gì
    void syncReminders().catch(() => undefined);
    startGoalWatch();
  }, []);

  const today = dayKey(new Date());
  const streak = streakWithFreezes(activity, xpByDay, frozenDays);
  const gp = goalProgress(activity[today] ?? 0, goal);
  const due = dueCards(srs).length;
  const course = getCourse();
  const visibleCourse = { ...course, units: course.units.filter((unit) => unitVisible(unit)) };
  const firstIntro = visibleCourse.units.find(isIntroUnit);
  const next = nextLesson(visibleCourse, lessons, testedOut, defaultVisible, skipIntro);
  if (!next) return <>
    <p role="status" className="ct-note">{t(hasUnsupportedLessons(course.units) ? 'updateForLessons' : 'notFound')}</p>
    <Link to="/tien-do" className="quiet">{t('progressShortcut')}</Link>
    {showPlacement && <Link to="/bat-dau" className="quiet">{t('placement')}</Link>}
  </>;
  const nextUnit = visibleCourse.units.find((u) => u.lessons.some((l) => l.id === next.id))!;
  const statuses = lessonStatuses(visibleCourse, lessons, testedOut, defaultVisible, skipIntro);
  const isNew = Object.keys(lessons).length === 0 && Object.keys(testedOut).length === 0;

  const pad = (n: number) => String(n).padStart(2, '0');
  const stopsOf = (u: (typeof visibleCourse.units)[number]) => u.lessons.filter(defaultVisible);
  const props = ['village', 'market', 'river'] as const;

  const testOut = (u: Unit, done: boolean) => !testedOut[u.id] && !done && canTestOut(u) && (
    <Link to={`/kiem-tra/${u.id}`} className="quiet inline-flex min-h-11 items-center whitespace-nowrap px-2 text-xs">{t('testOut')}</Link>
  );
  const dialectNote = (u: Unit) => !!u.dialectNotes?.length && <DialectDetails ids={u.dialectNotes} />;

  const unitName = (u: Unit) => en ? u.titleEn : u.title;
  const lessonName = (l: Lesson) => en ? l.titleEn : l.title;
  const progressOf = (u: Unit) => unitProgress(u, lessons, defaultVisible);
  const progressDots = (u: Unit, p = progressOf(u)) => (
    <span className="hud-progress" role="group" aria-label={t('stepsDone', { done: p.done, total: p.total })}>
      <span><b>{p.done} / {p.total}</b> {t('stepsWord')}</span>
      <span aria-hidden="true" className="hud-dots">
        {stopsOf(u).map((l) => <i key={l.id} className={statuses[l.id] === 'done' ? 'lit' : ''} />)}
      </span>
    </span>
  );
  const chapterNo = visibleCourse.units.indexOf(nextUnit) + 1;
  const chapterDone = Boolean(testedOut[nextUnit.id]) || progressOf(nextUnit).done >= stopsOf(nextUnit).length;
  const activeStatus = statuses[next.id];
  const activeIdx = stopsOf(nextUnit).findIndex((l) => l.id === next.id);
  // Như SessionRunner: thẻ dạy không được tính là câu hỏi.
  const count = questionCount(next.exercises);
  const mission = (
    <div className="map-active" id="current-mission">
      <div className="mission">
        <p className="eyebrow mission-kicker">{t('stopEyebrow', { n: pad(activeIdx + 1), q: Math.max(count, 1) })}</p>
        <h3>{lessonName(next)}</h3>
        <p>{activeStatus === 'skipped' ? t('lessonSkipped') : unitName(nextUnit)}</p>
        {activeStatus === 'done' && <span className="sr-only">{t('lessonDone')}</span>}
        <Link to={lessonHref(next)} aria-current={activeStatus === 'next' ? 'step' : undefined} data-lesson={next.id} data-state={activeStatus} className="cta play">
          <CuIcon id="play" />
          {isNew ? t('startFirst') : t(activeStatus === 'next' ? 'continue' : 'enterStop')}
          {!isNew && <span className="sr-only">: {lessonName(next)}</span>} <CuIcon id="back" viewBox="0 0 24 24" className="ct-path-arrow" />
        </Link>
      </div>
    </div>
  );

  const map = (u: Unit, n: number, showMission = false) => {
    const stops = stopsOf(u);
    const completed = Boolean(testedOut[u.id]) || progressOf(u).done >= stops.length;
    const castKind = n % 2 ? 'elder' : 'mai';
    const positions = [18, 65, 24, 67];
    const isMission = (i: number) => showMission && i === activeIdx;
    const positionsAt = (i: number) => {
      const x = positions[i % positions.length]!;
      // Chừa chiều ngang cho thẻ lớn; cùng tọa độ được dùng ở cả hai đầu của đường nối.
      return isMission(i) ? (x > 50 ? 84 : 16) : x;
    };
    return (
      <div className="map ct-map">
        <svg className="map-diorama" viewBox="0 0 260 168" aria-hidden="true"><use href="#cu-home-scene" /></svg>
        <span className="map-coordinate" aria-hidden="true">{unitName(u).toLocaleUpperCase(en ? 'en' : 'vi')}<span>✦</span></span>
        <span className="prop pond-corner" aria-hidden="true"><CuIcon id="lotus-prop" viewBox="0 0 100 82" /></span>
        <div className="map-cast" aria-hidden="true">
          <div className="village-island">
            <span className="prop map-prop"><CuIcon id={`${props[(n - 1) % 3]}-prop`} viewBox="0 0 100 82" /></span>
          </div>
          <img className={`cast ${castKind}`} src={CU_CAST[castKind]} alt="" width="125" height="154" loading="lazy" decoding="async" />
          <span>{castKind === 'elder' ? 'Bà Năm' : 'Mai'}</span>
        </div>
        <div className="ct-map-rows">
          {stops.map((lesson, i) => {
            const x = positionsAt(i);
            const from = i === 0 ? x : (positionsAt(i - 1) + x) / 2;
            const to = (x + positionsAt(i + 1)) / 2;
            const state = statuses[lesson.id];
            const style = { '--stop-x': `${x}%` } as CSSProperties;
            if (isMission(i)) {
              return (
                <div key={lesson.id} className={`ct-map-row ct-map-mission${x > 50 ? ' is-right' : ''}`} style={style}>
                  <Trail from={from} x={x} to={to} done={state === 'done'} />
                  {mission}
                </div>
              );
            }
            const placement = x > 50 ? ' map-right' : '';
            const stopClass = `map-stop ct-map-stop${placement}`;
            const label = <>
              <span className="pin" aria-hidden="true">{state === 'done' ? <CuIcon id="checkmark" /> : state === 'skipped' ? <CuIcon id="train-flag" /> : i + 1}</span>
              <span className="pin-copy">
                <strong>{lessonName(lesson)}</strong>
                {state === 'done' && <small className="sr-only">{t('lessonDone')}</small>}
                {state === 'skipped' && <small>{t('lessonSkipped')}</small>}
                {state === 'open' && <small className="sr-only">{t('lessonOpen')}</small>}
              </span>
            </>;
            return (
              <div key={lesson.id} className="ct-map-row" style={style}>
                <Trail from={from} x={x} to={to} done={state === 'done'} />
                {state === 'open' ? (
                  <button type="button" className={stopClass} data-lesson={lesson.id} data-state={state}
                    aria-haspopup="dialog" onClick={(e) => setEarly({ lesson, trigger: e.currentTarget })}>{label}</button>
                ) : (
                  <Link to={lessonHref(lesson)} className={stopClass} data-lesson={lesson.id} data-state={state}>{label}</Link>
                )}
              </div>
            );
          })}
          <div className="ct-map-row" style={{ '--stop-x': `${positionsAt(stops.length)}%` } as CSSProperties}>
            <Trail from={(positionsAt(Math.max(0, stops.length - 1)) + positionsAt(stops.length)) / 2} x={positionsAt(stops.length)} end done={completed} />
            <div className={`map-stop ct-map-stop reward${positionsAt(stops.length) > 50 ? ' map-right' : ''}`} data-state={completed ? 'done' : 'locked'}>
              <span className="pin" aria-hidden="true"><CuIcon id="stamp" /></span>
              <span className="pin-copy"><strong>{t('rewardTitle', { n: pad(n) })}</strong><small>{t(completed ? 'rewardReady' : 'rewardLocked')}</small></span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const goalRatio = Math.round(gp.ratio * 100);
  const goalLabel = t('goalToday', { m: gp.minutes, goal });
  const stats = (
    <div className="ct-head-stats">
      <span className="pill amber streak-button" aria-label={t('streak', { n: streak })}>
        <CuIcon id="flag" /><span data-testid="streak">{streak}</span>{' '}{t(streak === 1 ? 'streakWordOne' : 'streakWord')}
      </span>
      <span className="pill ct-head-xp" aria-label={t('xpLabel')}><span data-testid="xp">{totalXp(xpByDay)}</span> XP</span>
      <span className="ct-goal-ring" role="progressbar" aria-label={goalLabel} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={goalRatio} title={goalLabel}>
        <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" /><circle cx="16" cy="16" r="13" pathLength="100" strokeDasharray={`${goalRatio} 100`} /></svg>
        <CuIcon id={gp.met ? 'checkmark' : 'sun'} />
      </span>
    </div>
  );

  return (
    <div className="panel ct-path">
      <CuSprite />
      {headSlot && createPortal(stats, headSlot)}
      {early && <Suspense fallback={null}><EarlyLessonDialog title={lessonName(early.lesson)} href={lessonHref(early.lesson)}
        onClose={() => { setEarly(null); early.trigger.focus({ preventScroll: true }); }} /></Suspense>}
      {(info || infoHash) && <Suspense fallback={null}>
        <PathInfo dialect={info?.kind === 'dialect' ? nextUnit.dialectNotes : undefined} hash={infoHash} showPlacement={showPlacement}
          onClose={() => {
            setInfo(null);
            if (infoHash) navigate({ search, hash: '' }, { replace: true, state });
            (info?.trigger ?? badgesButton.current)?.focus({ preventScroll: true });
          }} />
      </Suspense>}
      {freezeUsed > 0 && (
        <p role="status" className="ct-note">
          {t('freezeUsed', { n: freezeUsed })}
        </p>
      )}

      <Suspense fallback={null}>
        <Motivation part="notice" />
      </Suspense>

      <section aria-labelledby="ct-path" className="ct-chapters">
        <h2 id="ct-path" className="sr-only">
          {t('pathTitle')}
        </h2>
        {nextUnit === firstIntro && <h3 className="ct-intro-title">{t('introTitle')}</h3>}
        {/* Chương đang học: bản đồ có cảnh, đường đi, nhân vật và nhiệm vụ nổi bật (một điểm nhấn) */}
        <section role="region" aria-labelledby={`ct-${nextUnit.id}`} className="world">
          <header className="world-hud">
            <div className="world-heading">
              <span className="chapter-sticker" aria-hidden="true"><CuIcon id="book" /><i>{pad(chapterNo)}</i></span>
              <div><p className="eyebrow">{t('chapterEyebrow', { n: pad(chapterNo) })}</p><h2 id={`ct-${nextUnit.id}`}>{unitName(nextUnit)}</h2></div>
            </div>
            <div className="ct-world-meta">
              {testedOut[nextUnit.id] ? <strong className="ct-unit-pass">{t('unitPassed')}</strong> : progressDots(nextUnit)}
              {testOut(nextUnit, chapterDone)}
            </div>
          </header>
          <div className="ct-shortcuts">
            <Link to="/on-tap" aria-label={due > 0 ? `${t('reviewTitle')}, ${t('reviewCount', { n: due })}` : undefined}>
              <span className="quiet"><CuIcon id="repeat" />{due > 0 && <small aria-hidden="true">{due}</small>}</span>
              <span>{t('reviewTitle')}</span>
            </Link>
            <Link to="/xung-ho" aria-label={t('glossaryTitle')}>
              <span className="quiet"><CuIcon id="book" /></span><span>{t('glossaryShortcut')}</span>
            </Link>
            {!!nextUnit.dialectNotes?.length && <button type="button" aria-haspopup="dialog"
              onClick={(e) => setInfo({ kind: 'dialect', trigger: e.currentTarget })}>
              <span className="quiet"><CuIcon id="chat" /></span><span>{t('dialectShortcut')}</span>
            </button>}
            <Link to="/tien-do">
              <span className="quiet"><CuIcon id="train-flag" /></span><span>{t('progressShortcut')}</span>
            </Link>
            <button type="button" ref={badgesButton} aria-haspopup="dialog"
              onClick={(e) => setInfo({ kind: 'badges', trigger: e.currentTarget })}>
              <span className="quiet"><CuIcon id="stamp" /></span><span>{t('badgesShortcut')}</span>
            </button>
          </div>
          {map(nextUnit, chapterNo, true)}
        </section>

        {/* Chương đang học luôn ở trên và mở; các chương khác mở theo ý người học. */}
        {visibleCourse.units.filter((u) => u !== nextUnit).map((u) => {
          const p = progressOf(u);
          const n = visibleCourse.units.indexOf(u) + 1;
          const open = openUnits[u.id] ?? false;
          return (
            <section key={u.id} role="region" aria-labelledby={`ct-${u.id}`}>
              <details className="world ct-unit"
              onToggle={(event) => {
                const isOpen = event.currentTarget.open;
                setOpenUnits((previous) => previous[u.id] === isOpen ? previous : { ...previous, [u.id]: isOpen });
              }}>
              <summary className="ct-unit-toggle">
                <span id={`ct-${u.id}`} className="ct-unit-name">{unitName(u)}</span>
                {testedOut[u.id] ? <span className="ct-unit-pass">{t('unitPassed')}</span> : progressDots(u, p)}
                <span className="ct-unit-arrow"><CuIcon id="back" viewBox="0 0 24 24" className="ct-path-arrow" /></span>
              </summary>
              {open && <>{map(u, n)}{testOut(u, p.done >= p.total)}{dialectNote(u)}</>}
              </details>
            </section>
          );
        })}
        {hasUnsupportedLessons(course.units) && <p role="status" className="ct-fine">{t('updateForLessons')}</p>}
      </section>
    </div>
  );
}

function Trail({ from, x, to = x, end, done }: { from: number; x: number; to?: number; end?: boolean; done?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const [height, setHeight] = useState(52);
  useLayoutEffect(() => {
    const row = ref.current!.parentElement!;
    const measure = () => setHeight(row.getBoundingClientRect().height || 52);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  // Hai nửa dùng cùng khoảng điều khiển dọc 4px và cùng nửa độ lệch ngang tại mép hàng.
  const edge = 400 / height;
  const start = from === x ? `M${x} 20` : `M${from} 0 C${(from + x) / 2} ${edge} ${x} 9 ${x} 18`;
  const d = `${start}${end ? 'V50' : `V82 C${x} 91 ${(x + to) / 2} ${100 - edge} ${to} 100`}`;
  return <svg ref={ref} className="ct-map-segment" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-walked={done}>
    <path d={d} vectorEffect="non-scaling-stroke" /><path d={d} vectorEffect="non-scaling-stroke" />
  </svg>;
}

function DialectDetails({ ids }: { ids: readonly string[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} className="ct-dialect px-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-xs font-extrabold text-ink">{t('dialectCard')}</summary>
      {open && (
        <Suspense fallback={<div aria-busy="true" className="h-24" />}>
          <DialectCard ids={ids} />
        </Suspense>
      )}
    </details>
  );
}
