import { lazy, Suspense, type ReactNode } from 'react';

import type { CuZone } from './CuPage.js';

/** Huy hiệu chuỗi ngày nạp LƯỜI (kho tiến độ + huy hiệu nặng hơn cả màn): hiện sau khi chunk về, nằm góc phải nên không xê dịch tiêu đề */
/** Bộ symbol SVG (vài kB) + huy hiệu chuỗi ngày (kho tiến độ nặng) nạp LƯỜI trong MỘT chunk: icon chỉ là `<use>` nên tự hiện khi bộ symbol về; huy hiệu nằm góc phải nên không xê dịch tiêu đề */
const CuChrome = lazy(() => import('./CuStreak.js').then((m) => ({ default: m.CuChrome })));

/**
 * Khung màn của giao diện mới (markup trích từ prototype): `.cu` → `.workspace[data-zone]` → `header.app-head`.
 * `action` thay huy hiệu chuỗi ngày ở góc phải khi màn có nút riêng. Cần nạp `cu-social.css` cùng màn (tải lười).
 */
export function CuSocialScreen({ zone, eyebrow, title, action, compactTitle, children }: { compactTitle?: boolean; zone: CuZone; eyebrow: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="cu cu-screen" data-compact-title={compactTitle ? "" : undefined}>
      <div className="workspace" data-zone={zone}>
        <header className="app-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 id="view-title">{title}</h1>
          </div>
          {action && <div className="head-end">{action}</div>}
          <Suspense fallback={null}>
            <CuChrome streak={!action} />
          </Suspense>
        </header>
        <div className="panel">{children}</div>
      </div>
    </div>
  );
}
