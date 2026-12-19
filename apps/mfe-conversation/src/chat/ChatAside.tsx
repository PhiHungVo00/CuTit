import { Link } from 'react-router-dom';
import { dayKey, useLearner } from '@vietlearning/state';
import { useProgress } from '@vietlearning/state/progress';
import { useT } from '../i18n';

export default function ChatAside() {
  const t = useT();
  const minutes = useLearner((st) => Math.round((st.activity[dayKey(new Date())] ?? 0) / 60));
  const goal = useProgress((st) => st.dailyGoal);
  return (
        <aside className="chat-aside" aria-label={t('asideToday')}>
          <div>
            <small>{t('asideToday')}</small>
            <p className="big">
              {minutes} <span>{t('asideMinutes', { goal })}</span>
            </p>
            <p className="bar" role="presentation">
              <span style={{ width: `${Math.min(100, Math.round((minutes / Math.max(1, goal)) * 100))}%` }} />
            </p>
            <p>{t('asideHint')}</p>
            <Link to="/">{t('asideTasks')}</Link>
          </div>
          <div className="tip">
            <small>{t('asideTipEyebrow')}</small>
            <h3>{t('asideTipTitle')}</h3>
            <p>{t('asideTipText')}</p>
            <Link to="/xung-ho">{t('asideTipLink')}</Link>
          </div>
        </aside>
  );
}
