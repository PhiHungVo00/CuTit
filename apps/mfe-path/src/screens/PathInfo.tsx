import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useLearner } from '@vietlearning/state';
import { learnedDays, useProgress, weekCalendar } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { MotivationPanel } from '../motivation/Motivation';
import DialectCard from './DialectCard';
import { GoalPanel } from './GoalPanel';
import { PathDialog } from './PathDialog';

export default function PathInfo({ dialect, hash, showPlacement, onClose }: {
  dialect?: readonly string[]; hash: string; showPlacement: boolean; onClose: () => void;
}) {
  const t = useT();
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.slice(1)) ?? document.getElementById('ct-goal');
    target?.scrollIntoView?.();
  }, [hash]);
  return (
    <PathDialog title={t(dialect ? 'dialectCard' : 'badgesShortcut')} dismissLabel={t('closeInfo')} onClose={onClose}>
      {() => <div className="grid grid-cols-1 gap-4">
        {dialect ? <DialectCard ids={dialect} /> : <>
          <WeekCard />
          <MotivationPanel />
          <GoalPanel expanded={hash === '#ct-goal' || hash === '#ct-reminder'} />
          {showPlacement && <Link to="/bat-dau" className="quiet">{t('placement')}</Link>}
          <p className="ct-fine">{t('pathNote')}</p>
        </>}
      </div>}
    </PathDialog>
  );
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
