import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { defineMessages, useLearner } from '@vietlearning/state';
import { clearXpArrival, getXpArrival, streakWithFreezes, totalXp, useProgress } from '@vietlearning/state/progress';
import { CuIcon } from '@vietlearning/ui/cu-icon';
import './tab-study.css';

const { useT } = defineMessages(
  { progress: 'Xem tiến độ', one: 'ngày', many: 'ngày', description: '{n} ngày liên tiếp' },
  { progress: 'See progress', one: 'day', many: 'days', description: '{n}-day streak' }
);

/** Cùng một nguồn dữ liệu cho năm tab; không chạy lại hiệu ứng XP khi chỉ đổi tab. */
export default function TabStudyBar() {
  const t = useT();
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const xp = totalXp(xpByDay);
  const streak = streakWithFreezes(activity, xpByDay, frozenDays);
  const [arrival] = useState(() => getXpArrival(xp));
  useEffect(() => { if (arrival) clearXpArrival(arrival); }, [arrival]);
  const counting = arrival?.to === xp;
  return (
    <Link className="tab-study-link" to="/tien-do" aria-label={`${t('progress')}: ${t('description', { n: streak })}, ${xp} XP`}>
      <span className="tab-study-streak"><CuIcon id="flag" /><span data-testid="streak">{streak}</span>{' '}{t(streak === 1 ? 'one' : 'many')}</span>
      <span className="ct-head-xp">
        <span className={counting ? 'ct-xp-count' : undefined}
          style={counting ? { '--xp-from': arrival.from, '--xp-to': xp } as CSSProperties : undefined}>
          <span data-testid="xp">{xp}</span>{counting && <i aria-hidden="true" />}
        </span> XP
      </span>
    </Link>
  );
}
