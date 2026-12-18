import { lazy, Suspense, useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { cefrLabel, useLearner } from '@vietlearning/state';
import { useT } from '../../i18n';
import { useDeferredWidget } from '../../components/useDeferredWidget';
import { welcomeSeen } from '../../shell/welcomeFlag';

/**
 * Lộ trình (nút “Học tiếp”, ôn hôm nay, bản đồ unit) nằm trong chunk lazy của mfe-path để bundle đầu
 * giữ trong ngân sách. Bắt đầu tải NGAY khi module này được đánh giá (song song lúc React khởi tạo),
 * không đợi tới lúc render; trong lúc chờ hiện khung xương (skeleton).
 */
const loadPath = () => import('./PathHomeRoute');
const loadCheckpoint = () => import('./HomeCheckpoint');
// Mở thẳng một màn khác (deep link) thì không tải trước chunk lộ trình
if (typeof location !== 'undefined' && location.pathname === '/') {
  void loadPath().catch(() => undefined);
  void loadCheckpoint().catch(() => undefined);
}
const PathHome = lazy(loadPath);

const HomeCheckpoint = lazy(loadCheckpoint);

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
  // Người mới thật sự (chưa xếp lớp, chưa chọn ở màn chào): mời Đăng nhập / Tạo tài khoản / Học thử bằng khách
  const { pathname, state } = useLocation();
  const openSpotlight = state?.learnerTour === true;
  const [welcome, setWelcome] = useState(() => openSpotlight || (!profile.onboarded && !welcomeSeen()));
  const showBubble = bubbleReady && pathname === '/' && !welcome && !openSpotlight;
  const closeWelcome = useCallback(() => setWelcome(false), []);
  const { Component: Welcome } = useDeferredWidget(loadWelcome, welcome, true);
  const { Component: CuTitBubble } = useDeferredWidget(loadBubble, showBubble, online);
  return (
    <div className="cu cu-screen">
      <div className="workspace">
        {/* Đầu trang vẽ ngay trong khi chờ chunk lộ trình. */}
        <header className="app-head">
          <div>
            <p className="eyebrow">
              {t('homeEyebrow')}{profile.onboarded && ` · ${t('homeLevel', { level: cefrLabel(profile.level) })}`}
            </p>
            <h1 id="view-title">{t('homeTitle')}</h1>
          </div>
          {/* Chỗ của huy hiệu chuỗi ngày: PathHome (lười) gắn vào đây bằng portal */}
          <div id="path-head-slot" />
        </header>
        {/* Banner nằm CÙNG khối Suspense với lộ trình: hiện cùng lúc, không bị lộ trình đẩy xuống => không xê dịch bố cục */}
        <Suspense fallback={<PathSkeleton />}>
          <PathHome checkpoint={<HomeCheckpoint showPlacement={!profile.onboarded} />} />
        </Suspense>
        {welcome && Welcome && <Welcome onClose={closeWelcome} openSpotlight={openSpotlight} />}
        {showBubble && CuTitBubble && <CuTitBubble />}
      </div>
    </div>
  );
}
