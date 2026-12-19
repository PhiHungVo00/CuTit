import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Unit } from '@vietlearning/content';
import { CuIcon } from '@vietlearning/ui/cu';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { learnedDays, useProgress, weekCalendar } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { MotivationPanel } from '../motivation/Motivation';
import { unitProgress } from '../path/pathModel';
import { GoalPanel } from './GoalPanel';
import { PathDialog } from './PathDialog';

const DialectCard = lazy(() => import('./DialectCard'));

export default function PathInfo({ chapter, chapters, currentId, hash, showPlacement, onBackFromHash, onSelect, onClose }: {
  chapter: Unit; chapters?: readonly Unit[]; currentId: string; hash: string; showPlacement: boolean;
  onBackFromHash: () => void; onSelect: (id: string) => void; onClose: () => void;
}) {
  const t = useT();
  const [section, setSection] = useState<'more' | 'dialectCard' | 'badgesShortcut'>('more');
  const dialect = chapter.dialectNotes;
  const view = chapters ? 'chapters' : hash ? 'badgesShortcut' : section === 'dialectCard' && !dialect?.length ? 'more' : section;
  const arrow = <CuIcon id="back" viewBox="0 0 24 24" className="ct-path-arrow" />;
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.slice(1)) ?? document.getElementById('ct-goal');
    target?.scrollIntoView?.();
  }, [hash]);
  return (
    <PathDialog title={t(view)} dismissLabel={t('closeInfo')} onClose={onClose}>
      {(close) => chapters ? <ChapterList units={chapters} viewedId={chapter.id} currentId={currentId} onSelect={(id) => { onSelect(id); close(); }} />
        : view === 'more' ? <>
          <ul className="m-0 list-none p-0">
            <li><Link to="/xung-ho" className="ct-sheet-row" onClick={close}><CuIcon id="book" /><span>{t('glossaryTitle')}</span>{arrow}</Link></li>
            {!!dialect?.length && <li><button type="button" className="ct-sheet-row" onClick={() => setSection('dialectCard')}>
              <CuIcon id="chat" /><span>{t('dialectCard')}</span>{arrow}
            </button></li>}
            <li><Link to="/tien-do" className="ct-sheet-row" onClick={close}><CuIcon id="train-flag" /><span>{t('progressShortcut')}</span>{arrow}</Link></li>
            <li><button type="button" className="ct-sheet-row" onClick={() => setSection('badgesShortcut')}>
              <CuIcon id="sparkle" /><span>{t('badgesShortcut')}</span>{arrow}
            </button></li>
          </ul>
          <p className="ct-fine">{t('pathNote')}</p>
          {showPlacement && <Link to="/bat-dau" className="quiet mt-2" onClick={close}>{t('placement')}</Link>}
        </> : <div className="grid grid-cols-1 gap-4">
          <button type="button" className="quiet justify-self-start" onClick={() => {
            setSection('more');
            if (hash) onBackFromHash();
          }}><CuIcon id="back" viewBox="0 0 24 24" />{t('back')}</button>
          {view === 'dialectCard' && dialect ? <Suspense fallback={<div aria-busy="true" className="h-24" />}>
            <DialectCard ids={dialect} />
          </Suspense> : <>
            <WeekCard />
            <MotivationPanel />
            <GoalPanel expanded={hash === '#ct-goal' || hash === '#ct-reminder'} />
          </>}
        </div>}
    </PathDialog>
  );
}

function ChapterList({ units, viewedId, currentId, onSelect }: {
  units: readonly Unit[]; viewedId: string; currentId: string; onSelect: (id: string) => void;
}) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const lessons = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  return <ul className="m-0 list-none p-0">
    {units.map((unit) => {
      const { done, total } = unitProgress(unit, lessons);
      return <li key={unit.id}>
        <button type="button" className="ct-sheet-row" aria-current={unit.id === viewedId || undefined} onClick={() => onSelect(unit.id)}>
          <span>{en ? unit.titleEn : unit.title}</span>
          <small className="text-right text-xs">
            {testedOut[unit.id] ? t('unitPassed') : `${done} / ${total} ${t('stepsWord')}`}
            {unit.id === currentId && <strong className="block">{t('currentChapter')}</strong>}
          </small>
        </button>
      </li>;
    })}
  </ul>;
}

function WeekCard() {
  const t = useT();
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const freezes = useProgress((s) => s.freezes);
  const week = weekCalendar(learnedDays(activity, xpByDay, []), frozenDays);
  return (
    <section className="card ct-week-card" aria-label={t('weekTitle')}>
      <h3>{t('weekTitle')}</h3>
      <span className="pill" role="group" aria-label={t('freezesLabel', { n: freezes })}>{t('freezes', { n: freezes })}</span>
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
  );
}
