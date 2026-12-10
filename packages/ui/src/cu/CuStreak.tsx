import { useLearner, useUiLanguage } from '@vietlearning/state';
import { streakWithFreezes, useProgress } from '@vietlearning/state/progress';
import { CuIcon } from './CuIcon.js';

import { CuSprite } from './CuSprite.js';

/** Huy hiệu chuỗi ngày ở góc đầu trang (cùng số với trang Học) */
export function CuStreak() {
  const en = useUiLanguage() === 'en';
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const n = streakWithFreezes(activity, xpByDay, frozenDays);
  return (
    <span className="pill amber streak-button" aria-label={en ? `${n} day streak` : `${n} ngày liên tiếp`}>
      <CuIcon id="flag" />
      <span>{n}</span> {en ? 'days' : 'ngày'}
    </span>
  );
}

/** Bộ symbol SVG + (tùy chọn) huy hiệu chuỗi ngày — một chunk lười duy nhất cho CuScreen */
export function CuChrome({ streak }: { streak: boolean }) {
  return (
    <>
      <CuSprite />
      {streak && <CuStreak />}
    </>
  );
}
