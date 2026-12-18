import { lazy, Suspense, type ReactNode } from 'react';
import { PathHomeClassic } from './PathHomeClassic';

// Bản mẫu có build riêng: phát hành/route bình thường không tải bản đồ thử hay CSS của nó.
const PathGamePreview = /* @__PURE__ */ lazy(() => import('./PathGamePreview'));

export function PathHome({ checkpoint }: { checkpoint?: ReactNode } = {}) {
  return import.meta.env.VITE_PATH_GAME_PREVIEW === '1'
    ? <Suspense fallback={null}><PathGamePreview checkpoint={checkpoint} /></Suspense>
    : <PathHomeClassic checkpoint={checkpoint} />;
}
