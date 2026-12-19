import { lazy, Suspense, type ReactNode } from 'react';
import type { CuZone } from './CuPage.js';

const Sprite = lazy(() => import('./CuSprite.js').then((m) => ({ default: m.CuSprite })));

/** Khung Bạn bè/Cài đặt; thanh số liệu thuộc Host và chỉ hiện ở tab gốc. */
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
          <Suspense fallback={null}><Sprite /></Suspense>
        </header>
        <div className="panel cu-social-panel">{children}</div>
      </div>
    </div>
  );
}
