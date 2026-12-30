import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { defineMessages, useLearner } from '@vietlearning/state';
import { streakWithFreezes, totalXp, useProgress } from '@vietlearning/state/progress';
import { clearXpArrival, getXpArrival } from '@vietlearning/state/xp-arrival';
import { CuIcon } from '@vietlearning/ui/cu-icon';
import { useDeferredWidget } from '../components/useDeferredWidget';

const { useT } = defineMessages(
  { progress: 'Xem tiến độ', one: 'ngày', many: 'ngày', notifications: 'Thông báo' },
  { progress: 'See progress', one: 'day', many: 'days', notifications: 'Notifications' }
);
const loadCount = () => import('../screens/thong-bao/NotificationCount');

/** Cùng một nguồn dữ liệu cho năm tab; không chạy lại hiệu ứng XP khi chỉ đổi tab. */
export default function TabStudyBar({ countReady = false }: { countReady?: boolean }) {
  const t = useT();
  const { Component: NotificationCount } = useDeferredWidget(loadCount, countReady, countReady);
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
    <>
    <div className="flex items-center border-b border-line" style={{ paddingLeft: 6 }}>
      <Link
        className="inline-flex min-h-11 items-center justify-center font-bold text-ink"
        style={{ position: 'relative', minWidth: 44, padding: '0 8px', borderRadius: 12 }}
        to="/thong-bao"
      >
        <span
          aria-hidden="true"
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 34,
            height: 34,
            borderRadius: 11,
            background: '#fdf1cf',
            border: '1.5px solid #e2c574'
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5c4338" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9Z" fill="#f7d06b" />
            <path d="M10 19a2.2 2.2 0 0 0 4 0" />
            <path d="M12 2v1.5" />
          </svg>
        </span>
        <span className="sr-only">{t('notifications')}</span>
        {NotificationCount && <NotificationCount />}
      </Link>
    </div>
    <Link className="flex min-h-11 flex-1 items-center justify-end gap-3 border-b border-line px-3 text-sm font-bold text-ink" to="/tien-do">
      <span className="sr-only">{t('progress')}: </span>
      <span className="tab-study-streak inline-flex items-center gap-1"><CuIcon id="flag" className="size-5" /><span data-testid="streak">{streak}</span>{' '}{unit}</span>{' '}
      <span className="ct-head-xp rounded-lg bg-surface-2 px-2 py-1 tabular-nums">
        <span className={counting ? 'ct-xp-count' : undefined}
          style={counting ? { '--xp-from': arrival.from, '--xp-to': xp } as CSSProperties : undefined}>
          <span data-testid="xp">{xp}</span>{counting && <i aria-hidden="true" />}
        </span> XP
      </span>
    </Link>
    </>
  );
}
