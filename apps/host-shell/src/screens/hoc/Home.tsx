import { Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { cefrLabel, useLearner } from '@vietlearning/state';
import { useT } from '../../i18n';
import { useDeferredWidget } from '../../components/useDeferredWidget';
import { HOME } from '../../routes';
import type { LearnerIntro } from '../../shell/welcomeFlag';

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

export function Home({ painted = false, bubbleReady = false, online = true, autoGuidance = false, replayRequested = false }: {
  painted?: boolean; bubbleReady?: boolean; online?: boolean; autoGuidance?: boolean; replayRequested?: boolean;
}) {
  const t = useT();
  const profile = useLearner((s) => s.profile);
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const [intro, setIntro] = useState<LearnerIntro | null>(() => autoGuidance && !profile.onboarded ? 'welcome' : null);
  const [showBubbleIntro, setShowBubbleIntro] = useState(false);
  useEffect(() => {
    if (!replayRequested) return;
    setIntro('replay');
    const { learnerTour: _replay, ...rest } = state;
    navigate(pathname + search + hash, { replace: true, state: rest });
  }, [hash, navigate, pathname, replayRequested, search, state]);
  const closeIntro = useCallback(() => setIntro(null), []);
  const activeIntro = intro === 'welcome' && !autoGuidance ? null : intro;
  // Màn chào khách mới chờ lần vẽ đầu; xem lại hướng dẫn (replay, do người dùng bấm) mở ngay
  const showIntro = activeIntro === 'replay' || (activeIntro === 'welcome' && painted);
  const { Component: Welcome, failed } = useDeferredWidget(loadWelcome, showIntro, online);
  const showBubble = bubbleReady && pathname === '/' && (!activeIntro || failed);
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
          <Link to="/huong-dan" className="home-guide" aria-label={t('homeGuide')} data-tour="home-guide">?</Link>
          {/* PathHome gắn riêng vòng mục tiêu của ngày vào đây */}
          <div id="path-head-slot" />
        </header>
        <Suspense fallback={<PathSkeleton />}>
          <PathHome />
        </Suspense>
        {activeIntro && Welcome && <Welcome key={activeIntro} onClose={closeIntro} intro={activeIntro} online={online}
          onStartTour={() => setShowBubbleIntro(true)} />}
        {showBubble && CuTitBubble && <CuTitBubble allowIntro={autoGuidance && showBubbleIntro} />}
      </div>
    </div>
  );
}
