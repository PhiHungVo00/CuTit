import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { defineMessages, useLearner } from '@vietlearning/state';
import { streakWithFreezes, totalXp, useProgress } from '@vietlearning/state/progress';
import { clearXpArrival, getXpArrival } from '@vietlearning/state/xp-arrival';
import { CuIcon } from '@vietlearning/ui/cu-icon';

const { useT } = defineMessages(
  { progress: 'Xem tiến độ', one: 'ngày', many: 'ngày' },
  { progress: 'See progress', one: 'day', many: 'days' }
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
  const unit = t(streak === 1 ? 'one' : 'many');
  return (
    <Link className="flex min-h-11 items-center justify-end gap-3 border-b border-line px-3 text-sm font-bold text-ink" to="/tien-do">
      <span className="sr-only">{t('progress')}: </span>
      <span className="tab-study-streak inline-flex items-center gap-1"><CuIcon id="flag" className="size-5" /><span data-testid="streak">{streak}</span>{' '}{unit}</span>{' '}
      <span className="ct-head-xp rounded-lg bg-surface-2 px-2 py-1 tabular-nums">
        <span className={counting ? 'ct-xp-count' : undefined}
          style={counting ? { '--xp-from': arrival.from, '--xp-to': xp } as CSSProperties : undefined}>
          <span data-testid="xp">{xp}</span>{counting && <i aria-hidden="true" />}
        </span> XP
      </span>
    </Link>
  );
}
