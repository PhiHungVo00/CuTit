import { Link } from 'react-router-dom';
import { dayKey, defineMessages, useLearner } from '@vietlearning/state';
import { useProgress } from '@vietlearning/state/progress';

const { useT } = defineMessages(
  {
    label: 'Nhịp học hôm nay',
    eyebrow: 'NHỊP HỌC HÔM NAY',
    minutes: '/ {goal} phút',
    hint: 'Bắt đầu một chặng để ghi nhận nhịp học.',
    tasks: 'Xem nhiệm vụ',
    tipEyebrow: 'MỘT CHÚT TIẾNG VIỆT',
    tipTitle: '“Dạ” và “ạ”',
    tipText: 'Một tiếng nhỏ ở đầu hay cuối câu làm lời chào lễ phép hơn.',
    tipLink: 'Xem cách xưng hô'
  },
  {
    label: 'Today’s study rhythm',
    eyebrow: 'TODAY’S STUDY RHYTHM',
    minutes: '/ {goal} min',
    hint: 'Start a stop to log your study time.',
    tasks: 'See tasks',
    tipEyebrow: 'A LITTLE VIETNAMESE',
    tipTitle: '“Dạ” and “ạ”',
    tipText: 'A small word at the start or end of a sentence makes a greeting more polite.',
    tipLink: 'See how to address people'
  }
);

/** Cột phải "Nhịp học hôm nay" của bản bàn giao (.context): chỉ hiện từ 811px, cạnh khung nội dung. */
export default function TodayRail() {
  const t = useT();
  const minutes = useLearner((st) => Math.round((st.activity[dayKey(new Date())] ?? 0) / 60));
  const goal = useProgress((st) => st.dailyGoal);
  return (
    <aside className="cu context today-rail" aria-label={t('label')}>
      <span className="eyebrow">{t('eyebrow')}</span>
      <section>
        <div className="score">
          <strong>{minutes}</strong>
          <span>{t('minutes', { goal })}</span>
        </div>
        <div className="meter" aria-hidden="true">
          <i style={{ width: `${Math.min(100, Math.round((minutes / Math.max(1, goal)) * 100))}%` }} />
        </div>
        <p>{t('hint')}</p>
        <Link className="rail-link" to="/">
          {t('tasks')}
        </Link>
      </section>
      <section className="note">
        <span className="eyebrow">{t('tipEyebrow')}</span>
        <h3>{t('tipTitle')}</h3>
        <p>{t('tipText')}</p>
        <Link className="rail-link" to="/xung-ho">
          {t('tipLink')}
        </Link>
      </section>
    </aside>
  );
}
