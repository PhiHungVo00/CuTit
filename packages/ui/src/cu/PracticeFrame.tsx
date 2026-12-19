import type { CSSProperties, ReactNode } from 'react';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { streakWithFreezes, useProgress } from '@vietlearning/state/progress';
import { CuIcon } from './CuIcon.js';
import { CuSprite } from './CuSprite.js';

/** Chip chuỗi ngày ở đầu trang (cùng số liệu với đầu lộ trình). */
function StreakChip() {
  const en = useUiLanguage() === 'en';
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const n = streakWithFreezes(activity, xpByDay, frozenDays);
  return (
    <span className="pill amber streak-button" aria-label={en ? `${n}-day streak` : `Chuỗi ${n} ngày`}>
      <CuIcon id="flag" />
      <span>{n}</span> {en ? 'days' : 'ngày'}
    </span>
  );
}

/**
 * Khung màn của khu Luyện tập theo prototype: nền .cu, sổ ôn màu tím nhạt (data-zone="practice"),
 * đầu trang có nhãn nhỏ + tiêu đề + chip chuỗi ngày. Chỉ nạp ở các chunk lười của khu này.
 */
export function PracticeFrame({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <div className="cu cu-screen">
      <CuSprite />
      <div className="workspace" data-zone="practice" style={{ '--workspace-top': '14px' } as CSSProperties}>
        <header className="app-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 id="view-title">{title}</h1>
          </div>
          <StreakChip />
        </header>
        <div className="panel">{children}</div>
      </div>
    </div>
  );
}
