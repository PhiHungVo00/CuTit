import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { cefrLabel, learnerStore, useLearner } from '@vietlearning/state';
import { SCREENS, prefetchScreen } from '../../routes';
import { useT } from '../../i18n';
import { useDeferredWidget } from '../../components/useDeferredWidget';
import { welcomeSeen } from '../../shell/welcomeFlag';

/**
 * Lộ trình (nút “Học tiếp”, ôn hôm nay, bản đồ unit) nằm trong chunk lazy của mfe-path để bundle đầu
 * giữ trong ngân sách. Bắt đầu tải NGAY khi module này được đánh giá (song song lúc React khởi tạo),
 * không đợi tới lúc render; trong lúc chờ hiện khung xương (skeleton).
 */
const loadPath = () => import('./PathHomeRoute');
// Mở thẳng một màn khác (deep link) thì không tải trước chunk lộ trình
if (typeof location !== 'undefined' && location.pathname === '/') void loadPath().catch(() => undefined);
const PathHome = lazy(loadPath);

const HomeLookup = lazy(() => import('./HomeLookup'));

/** Màn chào lần đầu (chunk lười, tải sau lần vẽ đầu => không đổi LCP của chữ dẫn) */
const loadWelcome = () => import('../../shell/WelcomeSheet');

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

export function Home() {
  const t = useT();
  const onboarding = SCREENS.find((s) => s.path === '/bat-dau');
  const profile = useLearner((s) => s.profile);
  // Người mới thật sự (chưa xếp lớp, chưa chọn ở màn chào): mời Đăng nhập / Tạo tài khoản / Học thử bằng khách
  const openSpotlight = useLocation().state?.learnerTour === true;
  const [welcome, setWelcome] = useState(() => openSpotlight || (!profile.onboarded && !welcomeSeen()));
  // Giữ nguyên hướng dẫn trong lượt đang xem, kể cả khi đồng bộ hoặc đổi ngôn ngữ.
  const [seenLead] = useState(() => learnerStore.getState().seenLead);
  const level = profile.onboarded ? profile.level : 0;
  useEffect(() => {
    if (!welcome && seenLead !== level) learnerStore.setState({ seenLead: level });
  }, [welcome, level, seenLead]);
  const label = level ? t('homeLevel', { level: cefrLabel(level) }) : '';
  const closeWelcome = useCallback(() => setWelcome(false), []);
  const { Component: Welcome } = useDeferredWidget(loadWelcome, welcome, true);
  return (
    <div className="cu cu-screen">
      <div className="workspace">
        {/* Đầu trang là chữ thường trực (không nằm trong chunk lười) => LCP là chữ */}
        <header className="app-head">
          <div>
            <p className="eyebrow">{t('homeEyebrow')}</p>
            <h1 id="view-title">{t('homeTitle')}</h1>
          </div>
          {/* Chỗ của huy hiệu chuỗi ngày: PathHome (lười) gắn vào đây bằng portal */}
          <div id="path-head-slot" />
        </header>
        {/* Dòng dẫn rộng hết lề: khối chữ lớn nhất của màn đầu và là chữ thường trực (không nằm trong chunk lười), nên LCP là chữ
            này (Lighthouse mobile, 4x CPU) chứ không phải tiêu đề chương/nút trong chunk lộ trình về muộn (đo CI: LCP 3,6 s) */}
        {seenLead === level ? (
          <details className="cu-lead">
            <summary>{label || t('homeHelp')}</summary>
            {t('homeLead')}
          </details>
        ) : (
          <p className="cu-lead">
            {label && label + ' · '}
            {t('homeLead')}
          </p>
        )}
        {/* Banner nằm CÙNG khối Suspense với lộ trình: hiện cùng lúc, không bị lộ trình đẩy xuống => không xê dịch bố cục */}
        <Suspense fallback={<PathSkeleton />}>
          <PathHome />
          {!profile.onboarded && onboarding && (
            <Link className="onboard-banner" to="/bat-dau" onPointerDown={() => prefetchScreen(onboarding)} onFocus={() => prefetchScreen(onboarding)}>
              <span aria-hidden="true">🌱</span>
              <span>
                <strong>{t('onboardTitle')}</strong>
                <br />
                {t('onboardBody')}
              </span>
            </Link>
          )}
          {/* Tra cứu: cũng nằm CÙNG khối Suspense (tránh CLS khi chunk về lệch nhau, đo 12/2026) */}
          <HomeLookup />
        </Suspense>
        {welcome && Welcome && <Welcome onClose={closeWelcome} openSpotlight={openSpotlight} />}
      </div>
    </div>
  );
}
