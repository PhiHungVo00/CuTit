import { Link } from 'react-router-dom';
import { dayKey, useLearner } from '@vietlearning/state';
import { goalProgress, learnedDays, totalXp, useProgress, weekCalendar } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import './desktop-context.css';

/** Cột phải của màn rộng (≥811px) theo `.context` của bản bàn giao: nhịp học hôm nay + một mẩu tiếng Việt. Chunk lười, chỉ tải khi màn đủ rộng. */
export default function DesktopContext() {
  const t = useT();
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const goal = useProgress((s) => s.dailyGoal);
  const gp = goalProgress(activity[dayKey(new Date())] ?? 0, goal);
  const week = weekCalendar(learnedDays(activity, xpByDay, []), frozenDays);
  const xp = totalXp(xpByDay);
  return (
    <div className="cu ctx-host">
      <aside className="context" aria-label={t('ctxRhythm')}>
        <span className="eyebrow">{t('ctxRhythm')}</span>
        <section>
          <div className="score">
            <strong>{gp.minutes}</strong>
            <span>{t('ctxMin', { goal })}</span>
          </div>
          <div className="meter" role="progressbar" aria-label={t('ctxRhythm')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gp.ratio * 100)}>
            <i style={{ width: `${gp.ratio * 100}%` }} />
          </div>
          <p>{gp.met ? t('ctxGoalMet') : gp.minutes ? t('ctxGoalToday', { m: gp.minutes, goal }) : t('ctxGoalStart')}</p>
          <p className="ctx-xp">
            <strong>{xp}</strong> XP
          </p>
          <ol className="ctx-week" aria-hidden="true">
            {week.map((d) => (
              <li key={d.day} data-status={d.status} />
            ))}
          </ol>
          <Link className="ctx-link" to="/tien-do">
            {t('ctxProgress')} <span aria-hidden="true">↗</span>
          </Link>
        </section>
        <section className="note">
          <span className="eyebrow">{t('ctxNoteEyebrow')}</span>
          <h3>{t('ctxNoteTitle')}</h3>
          <p>{t('ctxNoteBody')}</p>
          <Link className="ctx-link" to="/xung-ho">
            {t('ctxNoteLink')} <span aria-hidden="true">↗</span>
          </Link>
        </section>
      </aside>
    </div>
  );
}
