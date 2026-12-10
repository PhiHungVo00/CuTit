import type { CSSProperties, ReactNode } from 'react';
import { CuSprite } from './CuSprite.js';

export type CuZone = 'trail' | 'practice' | 'story' | 'friends' | 'passport';

/**
 * Khung trang chi tiết theo prototype: đầu trang (nhãn nhỏ + tiêu đề) lấy màu theo khu, nút quay lại tuỳ chọn, rồi thân trang.
 * Dùng cho các màn tra cứu/công cụ; không cần Router (nút quay lại do host truyền vào qua `back`).
 */
export function CuPage({ zone = 'practice', eyebrow, title, back, children }: { zone?: CuZone; eyebrow: string; title: string; back?: ReactNode; children: ReactNode }) {
  return (
    <div className="cu cu-screen" style={{ minHeight: '100dvh' }}>
      <CuSprite />
      <div className="workspace" data-zone={zone} style={{ ['--view-wash' as string]: `var(--zone-${zone})` } as CSSProperties}>
        <header className="app-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 id="view-title">{title}</h1>
          </div>
        </header>
        {back}
        <div className="panel">{children}</div>
      </div>
    </div>
  );
}
