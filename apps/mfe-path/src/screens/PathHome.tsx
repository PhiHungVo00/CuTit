import { lazy, Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getCourse, isIntroUnit, type Lesson, type Unit } from '@vietlearning/content';
import { afterPaint, EventBus } from '@vietlearning/shared';
import { dayKey, dueCards, learnerStore, useLearner, useUiLanguage } from '@vietlearning/state';
import { goalProgress, progressStore, useProgress } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { lessonStatuses, nextLesson, unitProgress } from '../path/pathModel';
import { lessonHref } from '../path/lessonHref';
import { canTestOut, defaultVisible, hasUnsupportedLessons, questionCount, unitVisible } from '../path/visibility';
import { peekSaved } from '../session/savedPeek';
import { CU_CAST, CuIcon, CuSprite } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import './path.css';

// GĐ4: huy hiệu + tổng kết tuần (một chunk lười, cùng module)
const Motivation = lazy(() => import('../motivation/Motivation'));
const EarlyLessonDialog = lazy(() => import('./EarlyLessonDialog'));
const PathInfo = lazy(() => import('./PathInfo'));

/**
 * Phần lộ trình của trang chủ (Host đặt dưới tiêu đề app, tải lazy):
 * một nút chính “Học tiếp”, lối riêng vào Ôn tập, chuỗi ngày/XP/mục tiêu, lịch tuần, bản đồ unit.
 */
export function PathHome() {
  const t = useT();
  const { hash, search, state } = useLocation();
  const navigate = useNavigate();
  const infoHash = /^#ct-(week-sum|goal|reminder)$/.test(hash) ? hash : '';
  const en = useUiLanguage() === 'en';
  const activity = useLearner((s) => s.activity);
  const srs = useLearner((s) => s.srs);
  const lessons = useProgress((s) => s.lessons);
  const lessonsDone = useProgress((s) => s.lessonsDone);
  const testedOut = useProgress((s) => s.testedOut);
  const goal = useProgress((s) => s.dailyGoal);
  const skipIntro = useLearner((s) => s.profile.skipIntro);
  const onboarded = useLearner((s) => s.profile.onboarded);
  const dialect = useLearner((s) => s.preferences.dialect);
  const [freezeUsed, setFreezeUsed] = useState(0);
  const [painted, setPainted] = useState(false);
  const [sheet, setSheet] = useState<'more' | 'chapters' | null>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const chapterButton = useRef<HTMLButtonElement>(null);
  const [viewedId, setViewedId] = useState<string>();
  const [early, setEarly] = useState<{ lesson: Lesson; trigger: HTMLButtonElement } | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setHeadSlot(document.getElementById('path-head-slot')), []);
  // Gói nội dung mới được áp dụng (host-shell phát `content:updated`): vẽ lại lộ trình theo nguồn mới
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => EventBus.getInstance().subscribe('content:updated', refresh), []);

  // Mở lộ trình: tiêu đóng băng cho ngày vừa lỡ (an toàn khi gọi nhiều lần)
  useEffect(() => {
    setFreezeUsed(progressStore.getState().settleFreezes(learnerStore.getState().activity));
    // Sau lần vẽ đầu mới nạp nhắc học: đặt lại lịch (bỏ mốc hôm nay nếu đã đạt mục tiêu); web thì không làm gì
    return afterPaint(() => {
      setPainted(true);
      void import('../motivation/reminders')
        .then(({ syncReminders, startGoalWatch }) => {
          void syncReminders().catch(() => undefined);
          startGoalWatch();
        })
        .catch(() => undefined);
    });
  }, []);

  const today = dayKey(new Date());
  const gp = goalProgress(activity[today] ?? 0, goal);
  const due = dueCards(srs).length;
  const course = getCourse();
  const visibleCourse = { ...course, units: course.units.filter((unit) => unitVisible(unit)) };
  const viewedUnit = visibleCourse.units.find((unit) => unit.id === viewedId);
  useEffect(() => {
    if (viewedId && !viewedUnit) setViewedId(undefined);
  }, [viewedId, viewedUnit]);
  const firstIntro = visibleCourse.units.find(isIntroUnit);
  const next = nextLesson(visibleCourse, lessons, testedOut, defaultVisible, skipIntro);
  // Mở màn: cuộn ngay tới bài đang học nếu nút bị che bởi khung nhìn hoặc thanh tab dưới.
  // Dời sang microtask vì App kéo màn về đầu trong effect chạy sau effect này.
  useEffect(() => {
    if (!hash) queueMicrotask(() => {
      const card = document.getElementById('current-mission');
      const r = card?.querySelector('a')?.getBoundingClientRect();
      if (r && r.bottom > innerHeight - 80) card?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    });
  }, []);
  if (!next) return <>
    <p role="status" className="ct-note">{t(hasUnsupportedLessons(course.units) ? 'updateForLessons' : 'notFound')}</p>
  </>;
  const nextUnit = visibleCourse.units.find((u) => u.lessons.some((l) => l.id === next.id))!;
  const statuses = lessonStatuses(visibleCourse, lessons, testedOut, defaultVisible, skipIntro);
  const isNew = Object.keys(lessons).length === 0 && Object.keys(testedOut).length === 0;

  const pad = (n: number) => String(n).padStart(2, '0');
  const stopsOf = (u: (typeof visibleCourse.units)[number]) => u.lessons.filter(defaultVisible);
  const props = ['village', 'market', 'river'] as const;

  const testOut = (u: Unit, done: boolean) => !testedOut[u.id] && !done && canTestOut(u) && (
    <Link to={`/kiem-tra/${u.id}`} className="hud-progress hud-action">{t('testOut')}</Link>
  );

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
  const chapter = viewedUnit ?? nextUnit;
  const isCurrent = chapter === nextUnit;
  const chapterNo = visibleCourse.units.indexOf(chapter) + 1;
  const chapterDone = progressOf(chapter).done >= stopsOf(chapter).length;
  const clearHash = () => navigate({ search, hash: '' }, { replace: true, state });
  const chaptersOpen = sheet === 'chapters' && !infoHash;
  const activeStatus = statuses[next.id];
  const activeIdx = stopsOf(nextUnit).findIndex((l) => l.id === next.id);
  const tracing = next.exercises.length > 0 && next.exercises.every((ref) => ref.type === 'trace' || ref.type === 'traceLetter');
  const count = tracing ? next.exercises.length : questionCount(next.exercises);
  // Bài đang làm dở trên máy này: nút chính thành “Làm tiếp”, kèm số câu đã làm hoặc còn để dành.
  const resume = peekSaved(`bai:${next.id}`, dialect);
  const mission = (
    <div className="map-active" id="current-mission">
      <div className="mission">
        <p className="eyebrow mission-kicker">{t(tracing ? 'traceEyebrow' : 'stopEyebrow', { n: pad(activeIdx + 1), q: Math.max(count, 1) })}</p>
        <h3>{lessonName(next)}</h3>
        <p>{activeStatus === 'skipped' ? t('lessonSkipped') : unitName(nextUnit)}</p>
        {resume && <p className="mission-resume">{resume.pending > 0 ? t('resumePending', { n: resume.pending }) : t(tracing ? 'resumeTrace' : 'resumeAt', { done: Math.min(tracing ? resume.pos : resume.answered, count), total: count })}</p>}
        {activeStatus === 'done' && <span className="sr-only">{t('lessonDone')}</span>}
        <Link to={lessonHref(next)} aria-current={activeStatus === 'next' ? 'step' : undefined} data-lesson={next.id} data-state={activeStatus} data-tour="home-lesson" className="cta play">
          <CuIcon id="play" />
          {resume ? t('resumeLesson') : isNew ? t('startFirst') : t(activeStatus === 'next' ? 'continue' : 'enterStop')}
          {(resume || !isNew) && <span className="sr-only">: {lessonName(next)}</span>} <CuIcon id="back" viewBox="0 0 24 24" className="ct-path-arrow" />
        </Link>
        {isNew && !lessonsDone && !resume && !onboarded && (
          <Link to="/bat-dau" className="ct-mission-placement">{t('firstPlacement')}</Link>
        )}
      </div>
    </div>
  );

  const map = (u: Unit, n: number, showMission = false) => {
    const stops = stopsOf(u);
    const completed = Boolean(testedOut[u.id]) || progressOf(u).done >= stops.length;
    const castKind = n % 2 ? 'elder' : 'mai';
    const isFirstChapter = n === 1;
    // React 18 chuyển thuộc tính HTML viết thường xuống DOM mà không cảnh báo.
    const castPriority = { fetchpriority: isFirstChapter ? 'high' : undefined };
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
          <img className={`cast ${castKind}`} alt="" width="125" height="154"
            loading={isFirstChapter ? 'eager' : 'lazy'} {...castPriority}
            decoding={isFirstChapter ? 'sync' : 'async'} src={CU_CAST[castKind]} />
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
  const goalRing = (
    <span className="ct-goal-ring" role="progressbar" aria-label={goalLabel} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={goalRatio} title={goalLabel}>
      <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" /><circle cx="16" cy="16" r="13" pathLength="100" strokeDasharray={`${goalRatio} 100`} /></svg>
      <CuIcon id={gp.met ? 'checkmark' : 'sun'} />
    </span>
  );

  return (
    <div className="panel ct-path">
      <CuSprite />
      {headSlot && createPortal(goalRing, headSlot)}
      {early && <Suspense fallback={null}><EarlyLessonDialog title={lessonName(early.lesson)} href={lessonHref(early.lesson)}
        onClose={() => { setEarly(null); early.trigger.focus({ preventScroll: true }); }} /></Suspense>}
      {(sheet || infoHash) && <Suspense fallback={null}>
        <PathInfo chapter={chapter} chapters={chaptersOpen ? visibleCourse.units : undefined} currentId={nextUnit.id}
          hash={infoHash}
          onBackFromHash={() => { setSheet('more'); clearHash(); }}
          onSelect={(id) => setViewedId(id === nextUnit.id ? undefined : id)}
          onClose={() => {
            setSheet(null);
            if (infoHash) clearHash();
            (chaptersOpen ? chapterButton : moreButton).current?.focus({ preventScroll: true });
          }} />
      </Suspense>}
      {freezeUsed > 0 && (
        <p role="status" className="ct-note">
          {t('freezeUsed', { n: freezeUsed })}
        </p>
      )}

      {/* Huy hiệu mới: nạp sau lần vẽ đầu, không tranh với bản đồ lộ trình */}
      {painted && (
        <Suspense fallback={null}>
          <Motivation part="notice" />
        </Suspense>
      )}

      <section aria-labelledby="ct-path" className="ct-chapters">
        <h2 id="ct-path" className="sr-only">
          {t('pathTitle')}
        </h2>
        {chapter === firstIntro && <h3 className="ct-intro-title">{t('introTitle')}</h3>}
        <section role="region" aria-labelledby={`ct-${chapter.id}`} className="world">
          <header className="world-hud">
            <div className="world-heading">
              <span className="chapter-sticker" aria-hidden="true"><CuIcon id="book" /><i>{pad(chapterNo)}</i></span>
              <h2 aria-labelledby={`ct-${chapter.id}`}>
                <button type="button" className="ct-chapter-button" data-tour="home-map" ref={chapterButton} aria-haspopup="dialog" onClick={() => setSheet('chapters')}>
                  <span className="eyebrow pill">
                    {t('chapterPicker', { n: chapterNo, total: visibleCourse.units.length })}
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </span>
                  <span id={`ct-${chapter.id}`}>{unitName(chapter)}</span>
                </button>
              </h2>
            </div>
            <div className="ct-world-meta">
              {testedOut[chapter.id] ? <strong className="text-xs">{t('unitPassed')}</strong> : progressDots(chapter)}
              {testOut(chapter, chapterDone)}
            </div>
          </header>
          {map(chapter, chapterNo, isCurrent)}
          <div className="ct-shortcuts">
            <Link to="/on-tap" className="hud-progress hud-action" aria-label={due > 0 ? `${t('reviewTitle')}, ${t(due === 1 ? 'reviewCountOne' : 'reviewCount', { n: due })}` : undefined}>
              <CuIcon id="repeat" />
              <span>{t('reviewTitle')}</span>
              {due > 0 && <> <small aria-hidden="true">{due}</small></>}
            </Link>
            <button type="button" className="hud-progress hud-action" ref={moreButton} aria-haspopup="dialog" onClick={() => setSheet('more')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01m7 0h.01m7 0h.01" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /></svg>
              <span>{t('more')}</span>
            </button>
            {!isCurrent && <button type="button" className="hud-progress hud-action" onClick={() => { setViewedId(undefined); chapterButton.current?.focus(); }}>
              {t('backToLesson')}
            </button>}
          </div>
        </section>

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
