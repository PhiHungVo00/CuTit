import { lazy, Suspense } from 'react';
import { ProgressScreen } from '@vietlearning/mfe-learner';
const DailyQuestPanel = lazy(() => import('./DailyQuestPanel'));

/** Tab Tiến độ vẫn tải như cũ; bảng nhiệm vụ là nhánh xem thử riêng. */
export default function ProgressRoute() {
  return <ProgressScreen questPanel={import.meta.env.VITE_DAILY_QUEST_PREVIEW === 'true'
    ? <Suspense fallback={null}><DailyQuestPanel /></Suspense> : undefined} />;
}
