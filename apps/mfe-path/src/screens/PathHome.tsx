import { Fragment, lazy, Suspense, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { getCourse, isIntroUnit } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { dayKey, dueCards, learnerStore, useLearner, useUiLanguage } from '@vietlearning/state';
import { goalProgress, learnedDays, progressStore, streakWithFreezes, totalXp, useProgress, weekCalendar } from '@vietlearning/state/progress';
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
const GoalPanel = lazy(() => import('./GoalPanel').then((module) => ({ default: module.GoalPanel })));

/**
 * Phần lộ trình của trang chủ (Host đặt dưới tiêu đề app, tải lazy):
 * một nút chính “Học tiếp”, lối riêng vào Ôn tập, chuỗi ngày/XP/mục tiêu, lịch tuần, bản đồ unit.
 */
export function PathHome({ checkpoint }: { checkpoint?: ReactNode } = {}) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const activity = useLearner((s) => s.activity);
  const srs = useLearner((s) => s.srs);
  const lessons = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const freezes = useProgress((s) => s.freezes);
  const goal = useProgress((s) => s.dailyGoal);
  const skipIntro = useLearner((s) => s.profile.skipIntro);
  const [freezeUsed, setFreezeUsed] = useState(0);
  const [extrasOpen, setExtrasOpen] = useState(false);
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
  const week = useMemo(() => weekCalendar(learnedDays(activity, xpByDay, []), frozenDays), [activity, xpByDay, frozenDays]);
  const due = dueCards(srs).length;
  const course = getCourse();
  const visibleCourse = { ...course, units: course.units.filter((unit) => unitVisible(unit)) };
  const firstIntro = visibleCourse.units.find(isIntroUnit);
  const next = nextLesson(visibleCourse, lessons, testedOut, defaultVisible, skipIntro);
  if (!next) return <><p role="status" className="ct-note">{t(hasUnsupportedLessons(course.units) ? 'updateForLessons' : 'notFound')}</p>{checkpoint}</>;
  const nextUnit = visibleCourse.units.find((u) => u.lessons.some((l) => l.id === next.id))!;
  const statuses = lessonStatuses(visibleCourse, lessons, testedOut, defaultVisible, skipIntro);
  const isNew = Object.keys(lessons).length === 0 && Object.keys(testedOut).length === 0;

  const pad = (n: number) => String(n).padStart(2, '0');
  const stopsOf = (u: (typeof visibleCourse.units)[number]) => u.lessons.filter(defaultVisible);
  const props = ['village', 'market', 'river'] as const;

  const trail = (u: (typeof visibleCourse.units)[number], labelId: string) => (
    <ol className="ct-trail" role="list" aria-labelledby={labelId}>
      {stopsOf(u).map((l, i) => {
        // Bài đang gợi ý đã có liên kết trên bản đồ. Giữ số thứ tự gốc của các bài còn lại.
        if (l.id === next.id) return null;
        const st = statuses[l.id];
        return (
          <li key={l.id}>
            <Link to={lessonHref(l)} data-state={st} className="ct-stop">
              <span aria-hidden="true" className="ct-pin">
                {st === 'done' ? '✓' : st === 'skipped' ? <CuIcon id="train-flag" className="size-5" /> : l.roleplay ? '🎭' : i + 1}
              </span>
              <span>
                <strong>{en ? l.titleEn : l.title}</strong>
                <small>{t(st === 'done' ? 'lessonDone' : st === 'skipped' ? 'lessonSkipped' : 'lessonOpen')}</small>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );

  const chapterFoot = (u: (typeof visibleCourse.units)[number], done: boolean) => {
    const showTestOut = !testedOut[u.id] && !done && canTestOut(u);
    const notes = u.dialectNotes;
    if (!showTestOut && !notes?.length) return null;
    return (
      <div className="ct-world-foot">
        {showTestOut && (
          <Link to={`/kiem-tra/${u.id}`} className="quiet ct-testout">
            {t('testOut')}
          </Link>
        )}
        {!!notes?.length && <DialectDetails ids={notes} />}
      </div>
    );
  };

  const hud = (u: (typeof visibleCourse.units)[number], n: number, p: { done: number; total: number }, Title: 'h2') => (
    <header className="world-hud">
      <div className="world-heading">
        <span className="chapter-sticker" aria-hidden="true">
          <CuIcon id="book" />
          <i>{pad(n)}</i>
        </span>
        <div>
          <p className="eyebrow">{t('chapterEyebrow', { n: pad(n) })}</p>
          <Title id={`ct-${u.id}`}>{en ? u.titleEn : u.title}</Title>
        </div>
      </div>
      {testedOut[u.id] ? <strong className="hud-progress">{t('unitPassed')}</strong> : (
        <div className="hud-progress" role="group" aria-label={t('stepsDone', { done: p.done, total: p.total })}>
          <span>
            <b>{p.done} / {p.total}</b> {t('stepsWord')}
          </span>
          <div aria-hidden="true" className="hud-dots">
            {stopsOf(u).slice(0, 6).map((l) => (
              <i key={l.id} className={statuses[l.id] === 'done' ? 'lit' : ''} />
            ))}
          </div>
        </div>
      )}
    </header>
  );

  const activeStops = stopsOf(nextUnit);
  const activeIdx = activeStops.findIndex((l) => l.id === next.id);
  // Như SessionRunner: thẻ dạy chỉ giới thiệu kiến thức, không phải câu hỏi.
  const count = questionCount(next.exercises);
  const chapterNo = visibleCourse.units.indexOf(nextUnit) + 1;
  const prevDone = [...activeStops.slice(0, Math.max(0, activeIdx))].reverse().find((l) => statuses[l.id] === 'done');
  const afterNext = activeStops[activeIdx + 1];
  const afterStatus = afterNext && statuses[afterNext.id];
  const activeP = unitProgress(nextUnit, lessons, defaultVisible);
  const chapterDone = Boolean(testedOut[nextUnit.id]) || activeP.done >= activeP.total;
  const activeStatus = statuses[next.id];
  const activeFoot = chapterFoot(nextUnit, chapterDone);
  const castKind = chapterNo % 2 ? 'elder' : 'mai';
  const castName = castKind === 'elder' ? 'Bà Năm' : 'Mai';
  const ActiveTitle = 'h2' as const;

  return (
    <div className="panel ct-path">
      <CuSprite />
      {headSlot &&
        createPortal(
          <span className="pill amber streak-button" aria-label={t('streak', { n: streak })}>
            <CuIcon id="flag" />
            <span data-testid="streak">{streak}</span> {t(streak === 1 ? 'streakWordOne' : 'streakWord')}
          </span>,
          headSlot
        )}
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
          {hud(nextUnit, chapterNo, activeP, ActiveTitle)}
          <div className="map">
            <svg className="map-diorama" viewBox="0 0 260 168" aria-hidden="true">
              <use href="#cu-home-scene" />
            </svg>
            <span className="map-coordinate" aria-hidden="true">
              {(en ? nextUnit.titleEn : nextUnit.title).toLocaleUpperCase(en ? 'en' : 'vi')}
              <span>✦</span>
            </span>
            <span className="prop pond-corner" aria-hidden="true">
              <CuIcon id="lotus-prop" viewBox="0 0 100 82" />
            </span>
            <svg className="trail-art" aria-hidden="true" viewBox="0 0 420 400" preserveAspectRatio="none">
              <path d="M73 20 C65 50,180 43,169 99 S104 175,114 205 S295 256,269 302 S96 320,101 388" />
              <path d="M73 20 C65 50,180 43,169 99 S104 175,114 205 S295 256,269 302 S96 320,101 388" />
              <path pathLength="1" className="trail-done" d={activeP.done ? 'M73 20 C65 50,180 43,169 99 S104 175,114 205' : 'M73 20 C69 36,90 42,110 47'} />
            </svg>
            {prevDone && (
              <div className="map-stop at-first" data-state="done">
                <span className="pin" aria-hidden="true">
                  <CuIcon id="checkmark" />
                </span>
                <div className="pin-copy">
                  <strong>{en ? prevDone.titleEn : prevDone.title}</strong>
                  <small>{t('stopPassed')}</small>
                </div>
              </div>
            )}
            <div className="map-cast" aria-hidden="true">
              <div className="village-island">
                <span className="prop map-prop" aria-hidden="true">
                  <CuIcon id={`${props[(chapterNo - 1) % 3]}-prop`} viewBox="0 0 100 82" />
                </span>
              </div>
              <img className={`cast ${castKind}`} src={CU_CAST[castKind]} alt="" width="125" height="154" loading="lazy" decoding="async" />
              <span>{castName}</span>
            </div>
            <div className="map-active" id="current-mission">
              <div className="active-pin" aria-hidden="true">
                <CuIcon id={activeStatus === 'skipped' ? 'train-flag' : activeStatus === 'done' ? 'checkmark' : 'play'} />
              </div>
              <div className="mission">
                <p className="eyebrow mission-kicker">{t('stopEyebrow', { n: pad(activeIdx + 1), q: Math.max(count, 1) })}</p>
                <h3>{en ? next.titleEn : next.title}</h3>
                <p>{activeStatus === 'skipped' ? t('lessonSkipped') : en ? nextUnit.titleEn : nextUnit.title}</p>
                <Link to={lessonHref(next)} aria-current={activeStatus === 'next' ? 'step' : undefined} data-state={activeStatus} className="cta play">
                  <CuIcon id="play" />
                  {isNew ? t('startFirst') : t(activeStatus === 'next' ? 'continue' : 'enterStop')}
                  {!isNew && <span className="sr-only">: {en ? next.titleEn : next.title}</span>} <span aria-hidden="true">→</span>
                </Link>
              </div>
            </div>
            <div className="map-stop reward" data-state={chapterDone ? 'done' : 'locked'}>
              <span className="pin" aria-hidden="true">
                <CuIcon id="stamp" />
              </span>
              <div className="pin-copy">
                <strong>{t('rewardTitle', { n: pad(chapterNo) })}</strong>
                <small>{chapterDone ? t('rewardReady') : t('rewardLocked')}</small>
              </div>
            </div>
            {afterNext && (
              <div className="map-stop at-last" data-state={afterStatus}>
                <span className="pin" aria-hidden="true">
                  <CuIcon id={afterStatus === 'done' ? 'checkmark' : afterStatus === 'skipped' ? 'train-flag' : 'book'} />
                </span>
                <div className="pin-copy">
                  <strong>{en ? afterNext.titleEn : afterNext.title}</strong>
                  <small>{t(afterStatus === 'done' ? 'lessonDone' : afterStatus === 'skipped' ? 'lessonSkipped' : 'lessonOpen')}</small>
                </div>
              </div>
            )}
          </div>
          <div className="map-links">
            <Link to="/on-tap" className="quiet map-link">
              <CuIcon id="train-flag" />
              <span>
                {t('reviewTitle')}<small>{due > 0 ? t('reviewCount', { n: due }) : t('reviewNone')}</small>
              </span>
              <b aria-hidden="true">→</b>
            </Link>
            <Link to="/xung-ho" className="quiet map-link">
              <CuIcon id="book" />
              <span>
                {t('glossaryTitle')}
                <small>{t('glossarySub')}</small>
              </span>
              <b aria-hidden="true">→</b>
            </Link>
          </div>
          {(activeStops.length > 1 || activeFoot) && (
            <div className="ct-all">
              {activeStops.length > 1 && (
                <>
                  <p id="ct-other-stops" className="eyebrow">{t('otherStops')}</p>
                  {trail(nextUnit, 'ct-other-stops')}
                </>
              )}
              {activeFoot}
            </div>
          )}
        </section>

        {/* Các chương còn lại */}
        {visibleCourse.units
          .filter((u) => u !== nextUnit)
          .map((u) => {
            const p = unitProgress(u, lessons, defaultVisible);
            const UnitTitle = 'h2' as const;
            return (
              <Fragment key={u.id}>
                {u === firstIntro && <h3 className="ct-intro-title">{t('introTitle')}</h3>}
                <section role="region" aria-labelledby={`ct-${u.id}`} className="world">
                  {hud(u, visibleCourse.units.indexOf(u) + 1, p, UnitTitle)}
                  {trail(u, `ct-${u.id}`)}
                  {chapterFoot(u, p.done >= p.total)}
                </section>
              </Fragment>
            );
          })}
        {hasUnsupportedLessons(course.units) && <p role="status" className="ct-fine">{t('updateForLessons')}</p>}
        <p className="ct-fine">{t('pathNote')}</p>
        <p className="ct-fine ct-draft">{t('draftContent')}</p>
      </section>

      {checkpoint}
      <details onToggle={(e) => setExtrasOpen(e.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-ink-soft">{t('pathExtras')}</summary>
        <div className="grid gap-4">
          <section aria-labelledby="ct-rhythm" className="card ct-rhythm">
            <span className="eyebrow" id="ct-rhythm">
              {t('todayRhythm')}
            </span>
            <div className="score">
              <strong>{gp.minutes}</strong>
              <span>/ {goal} min</span>
            </div>
            <div className="meter" role="progressbar" aria-label={t('goalLabel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gp.ratio * 100)}>
              <i style={{ width: `${gp.ratio * 100}%` }} />
            </div>
            <p>{gp.met ? t('goalMet') : t('goalToday', { m: gp.minutes, goal })}</p>
            <ul className="ct-chips" aria-label={t('statsLabel')}>
              <li className="pill" aria-label={t('xpLabel')}>
                <span data-testid="xp">{totalXp(xpByDay)}</span> XP
              </li>
              <li className="pill" aria-label={t('freezesLabel', { n: freezes })}>
                {t('freezes', { n: freezes })}
              </li>
            </ul>
            <ol className="ct-week" aria-label={t('weekTitle')}>
              {week.map((d) => (
                <li key={d.day} aria-label={`${t(`wd.${d.weekday}` as 'wd.0')} ${t(`day.${d.status}`)}`}>
                  <span className="ct-wd">{t(`wd.${d.weekday}` as 'wd.0')}</span>
                  <span aria-hidden="true" className="ct-day" data-status={d.status}>
                    {d.status === 'done' ? '✓' : d.status === 'frozen' ? '❄' : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {/* Panel lười (tổng kết tuần + huy hiệu) đặt dưới: nằm ngoài màn hình đầu nên không thành phần tử LCP muộn */}
          <Suspense fallback={null}>
            <Motivation part="panel" />
          </Suspense>

          {extrasOpen && <Suspense fallback={null}><GoalPanel /></Suspense>}
        </div>
      </details>
    </div>
  );
}

function DialectDetails({ ids }: { ids: readonly string[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} className="rounded-xl border border-line px-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-ink">{t('dialectCard')}</summary>
      {open && (
        <Suspense fallback={<div aria-busy="true" className="h-24" />}>
          <DialectCard ids={ids} />
        </Suspense>
      )}
    </details>
  );
}
