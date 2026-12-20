import { Suspense, useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { cefrLabel, useLearner } from '@vietlearning/state';
import { useT } from '../../i18n';
import { useDeferredWidget } from '../../components/useDeferredWidget';
import { useAfterFirstFrame } from '../../components/useAfterFirstFrame';
import { HOME } from '../../routes';
import { tourSeen, welcomeSeen, type LearnerIntro } from '../../shell/welcomeFlag';

/**
 * Lộ trình (nút “Học tiếp”, ôn hôm nay, bản đồ unit) nằm trong chunk lazy của mfe-path để bundle đầu
 * giữ trong ngân sách. lazyScreen nhớ module đã tải: mở thẳng "/" thì main.tsx chờ chunk (tối đa 1 s)
 * rồi vẽ thẳng, không qua Suspense (React 18 giữ nội dung thêm ~300–500 ms sau khi khung chờ đã hiện).
 * Chưa về hoặc chunk lỗi => vẫn hiện khung xương/khung báo lỗi như cũ.
 */
const PathHome = HOME.path.Component;

/** Màn chào và bong bóng tải ngoài gói đầu. */
const loadWelcome = () => import('../../shell/WelcomeSheet');
const loadBubble = () => import('../../shell/CuTitBubble');

function PathSkeleton() {
  const t = useT();
  return (
    <div aria-busy="true" role="status" aria-label={t('pathLoading')} className="flex flex-col gap-4">
      <div className="h-8 animate-pulse rounded-xl bg-surface-2" />
      <div className="h-16 animate-pulse rounded-xl bg-surface-2" />
      <div className="h-14 animate-pulse rounded-2xl bg-surface-2" />
      <div className="h-48 animate-pulse rounded-2xl bg-surface-2" />
    </div>
  );
}

export function Home({ bubbleReady = false, online = true }: { bubbleReady?: boolean; online?: boolean }) {
  const t = useT();
  const profile = useLearner((s) => s.profile);
  const { pathname, state } = useLocation();
  const [intro, setIntro] = useState<LearnerIntro | null>(() => {
    if (state?.learnerTour === true) return 'replay';
    if (!profile.onboarded && !welcomeSeen()) return 'welcome';
    return pathname === '/' && !tourSeen() ? 'tour' : null;
  });
  const closeIntro = useCallback(() => setIntro(null), []);
  // Bảng chào nạp sau lần vẽ đầu của màn Học: người mới thấy màn trước, bảng chào hiện ngay khung sau
  const firstFrame = useAfterFirstFrame();
  const { Component: Welcome, failed } = useDeferredWidget(loadWelcome, !!intro && firstFrame && (intro !== 'tour' || bubbleReady), online);
  const showBubble = bubbleReady && pathname === '/' && (!intro || failed);
  const { Component: CuTitBubble } = useDeferredWidget(loadBubble, showBubble, online);
  return (
    <div className="cu cu-screen">
      <div className="workspace">
        {/* Đầu trang vẽ ngay trong khi chờ chunk lộ trình. */}
        <header className="app-head home-head">
          <div>
            <p className="eyebrow">
              {t('homeEyebrow')}{profile.onboarded && ` · ${t('homeLevel', { level: cefrLabel(profile.level) })}`}
            </p>
          </div>
          <h1 id="view-title">{t('homeTitle')}</h1>
          {/* PathHome gắn riêng vòng mục tiêu của ngày vào đây */}
          <div id="path-head-slot" />
        </header>
        <Suspense fallback={<PathSkeleton />}>
          <PathHome />
        </Suspense>
        {intro && Welcome && <Welcome onClose={closeIntro} intro={intro} online={online} />}
        {showBubble && CuTitBubble && <CuTitBubble />}
      </div>
    </div>
  );
}
