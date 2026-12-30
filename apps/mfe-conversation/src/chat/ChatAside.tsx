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
          <div className="card">
            <small className="eyebrow">{t('asideToday')}</small>
            <p className="score">
              <strong>{minutes}</strong> <span>{t('asideMinutes', { goal })}</span>
            </p>
            <div className="meter" role="presentation">
              <i style={{ width: `${Math.min(100, Math.round((minutes / Math.max(1, goal)) * 100))}%` }} />
            </div>
            <p>{t('asideHint')}</p>
            <Link to="/">{t('asideTasks')}</Link>
          </div>
          <div className="card">
            <small className="eyebrow">{t('asideTipEyebrow')}</small>
            <h3>{t('asideTipTitle')}</h3>
            <p>{t('asideTipText')}</p>
            <Link to="/xung-ho">{t('asideTipLink')}</Link>
          </div>
        </aside>
  );
}
