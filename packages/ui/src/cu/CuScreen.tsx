import type { CSSProperties, ReactNode } from 'react';
import { CuSprite } from './CuSprite.js';

/**
 * Khung một màn độc lập theo prototype: đầu trang tô màu khu (app-head), nút quay lại, rồi nội dung.
 * Dùng cho các màn Luyện (ghép câu, xưng hô, phương ngữ) để cùng kiểu với bản đồ và bài học.
 */
export function CuScreen({ eyebrow, title, zone = 'practice', back, aside, children }: { eyebrow: string; title: string; zone?: 'practice' | 'story' | 'trail'; back?: ReactNode; /** chip bên phải đầu trang (chuỗi ngày) */ aside?: ReactNode; children: ReactNode }) {
  const style = { paddingTop: 'calc(14px + env(safe-area-inset-top))', display: 'flex', flexDirection: 'column', gap: 14, minHeight: 'calc(100dvh - 60px)', '--view-wash': `var(--zone-${zone})` } as CSSProperties;
  return (
    <div className="cu cu-screen" style={{ minHeight: '100dvh' }}>
      <CuSprite />
      <div className="workspace" style={style}>
        <header className="app-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 id="view-title">{title}</h1>
          </div>
          {aside}
        </header>
        {back}
        {children}
      </div>
    </div>
  );
}
