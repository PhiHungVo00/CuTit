import { Link } from 'react-router-dom';
import { dayKey, defineMessages, useLearner } from '@vietlearning/state';
import { goalProgress, learnedDays, totalXp, useProgress, weekCalendar } from '@vietlearning/state/progress';
import './desktop-context.css';

// Chỉ tải các chuỗi này cùng cột phải (≥811px).
const { useT } = defineMessages(
  {
    ctxRhythm: 'NHỊP HỌC HÔM NAY',
    ctxMin: '/ {goal} phút',
    ctxGoalToday: 'Hôm nay {m}/{goal} phút',
    ctxGoalMet: 'Đạt mục tiêu hôm nay ✓',
    ctxGoalStart: 'Bắt đầu một chặng để ghi nhận nhịp học.',
    ctxProgress: 'Xem tiến độ',
    ctxNoteEyebrow: 'MỘT CHÚT TIẾNG VIỆT',
    ctxNoteTitle: '“Dạ” và “ạ”',
    ctxNoteBody: 'Một tiếng nhỏ ở đầu hay cuối câu làm lời chào lễ phép hơn.',
    ctxNoteLink: 'Xem cách xưng hô'
  },
  {
    ctxRhythm: 'TODAY’S RHYTHM',
    ctxMin: '/ {goal} min',
    ctxGoalToday: 'Today {m}/{goal} min',
    ctxGoalMet: 'Daily goal reached ✓',
    ctxGoalStart: 'Start a stop on the map to log your rhythm.',
    ctxProgress: 'See progress',
    ctxNoteEyebrow: 'A LITTLE VIETNAMESE',
    ctxNoteTitle: '“Dạ” and “ạ”',
    ctxNoteBody: 'A small word at the start or end of a sentence makes a greeting more polite.',
    ctxNoteLink: 'See how to address people'
  }
);

// Vẽ thẳng: cột này nằm ngoài trang, gắn thêm <CuSprite /> sẽ trùng id với bộ biểu tượng của trang.
const Arrow = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[1em]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 17 17 7M8 7h9v9" />
  </svg>
);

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
            {t('ctxProgress')} <Arrow />
          </Link>
        </section>
        <section className="note">
          <span className="eyebrow">{t('ctxNoteEyebrow')}</span>
          <h3>{t('ctxNoteTitle')}</h3>
          <p>{t('ctxNoteBody')}</p>
          <Link className="ctx-link" to="/xung-ho">
            {t('ctxNoteLink')} <Arrow />
          </Link>
        </section>
      </aside>
    </div>
  );
}
