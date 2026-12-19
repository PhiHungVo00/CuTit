import { lazy, Suspense, type ReactNode } from 'react';

import type { CuZone } from './CuPage.js';

/** Các icon SVG tải lười, không kéo kho tiến độ vào nhóm màn xã hội. */
const CuChrome = lazy(() => import('./CuSprite.js').then((m) => ({ default: m.CuSprite })));

/**
 * Khung màn của giao diện mới (markup trích từ prototype): `.cu` → `.workspace[data-zone]` → `header.app-head`.
 * `action` là nút riêng ở góc phải, nếu có. Cần nạp `cu-social.css` cùng màn (tải lười).
 */
export function CuSocialScreen({ zone, eyebrow, title, action, headerArt, children }: { zone: CuZone; eyebrow: string; title: string; action?: ReactNode; headerArt?: ReactNode; children: ReactNode }) {
  return (
    <div className="cu cu-screen cu-social">
      <div className="workspace" data-zone={zone}>
        <header className="app-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 id="view-title">{title}</h1>
          </div>
          {headerArt}
          {action && <div className="head-end">{action}</div>}
          <Suspense fallback={null}>
            <CuChrome />
          </Suspense>
        </header>
        <div className="panel cu-social-panel">{children}</div>
      </div>
    </div>
  );
}
