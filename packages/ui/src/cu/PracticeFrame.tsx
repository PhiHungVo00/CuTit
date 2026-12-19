import type { CSSProperties, ReactNode } from 'react';
import { CuSprite } from './CuSprite.js';

/**
 * Khung màn của khu Luyện tập theo prototype: nền .cu, sổ ôn màu tím nhạt (data-zone="practice"),
 * đầu trang có nhãn nhỏ + tiêu đề. Chỉ nạp ở các chunk lười của khu này.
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
        </header>
        <div className="panel">{children}</div>
      </div>
    </div>
  );
}
