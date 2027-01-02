import { Suspense, useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { bootstrapNative } from './native/bootstrap';
import { SCREENS } from './routes';
import { t as tShell, useT } from './i18n';
import { useUiLanguage } from '@vietlearning/state';
import { Home } from './screens/hoc/Home';
import { legacyRoutes } from './screens/chung/LegacyRedirects';
import { TabBar } from './shell/TabBar';
import { useMinWidth } from './shell/useWideContext';
import { hasTabStudyBar, isFocusRoute } from './shell/navMap';
import { ScreenErrorBoundary } from './components/ScreenErrorBoundary';
import { useStudyTimer } from './study/useStudyTimer';
import { onNotice, readNotice } from './notice/notice';
import { recordRoute } from './shell/routeTrail';
import { SOCIAL_ENTRY_ENABLED } from './social/flag';
import { useDeferredWidget } from './components/useDeferredWidget';
import { afterPaint } from '@vietlearning/shared';
import { isNativeApp } from './native/platform';
import { pageTourId } from './shell/pageTourId';

const loadNotice = () => import('./notice/NoticeBanner');
// Chấm đỏ "có lời nhắn chưa đọc" trên tab Hồ sơ (Góp ý): chunk lười, hỏi Gateway sau lần vẽ đầu
const loadFeedback = () => import('./shell/FeedbackDot');
// Không chờ chấm góp ý: màn Tin nhắn có thể đã mở WebSocket ngay sau khi khởi động.
const loadIncoming = SOCIAL_ENTRY_ENABLED ? () => import('./shell/IncomingCallHost') : null;
// Cột phải "nhịp học hôm nay" của màn rộng: chunk lười, chỉ tải khi viewport ≥ 811px
const loadContext = () => import('./shell/DesktopContext');
const loadStudyBar = () => import('./shell/TabStudyBar');
// Hàng rào cập nhật: chunk lười, chỉ bản production; vẫn nạp khi offline (SW/gói cài đặt mang sẵn)
// vì hàng rào còn phải hiện lúc mất mạng nên tham số online của useDeferredWidget để true.
const loadDeferredUpdateLayer = () => import('./update/DeferredUpdateLayer');
const loadPageTour = () => import('./shell/LearnerSpotlight').then(({ PageTour }) => ({ default: PageTour }));

function useAfterFirstPaint(delayMs = 1200): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);
  return ready;
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function ScreenLoading() {
  return (
    <div className="screen-fallback" role="status">
      <div className="spinner" aria-hidden="true" />
      <span>{tShell('loading')}</span>
    </div>
  );
}

export function App({ firstGuidance = false }: { firstGuidance?: boolean }) {
  // Lần vẽ đầu thật (FCP): các widget nền chỉ nạp từ đây, không tranh tải/chạy với nội dung chính
  const [painted, setPainted] = useState(false);
  useEffect(() => afterPaint(() => setPainted(true)), []);
  const online = useOnline();
  const [notice, setNotice] = useState(readNotice);
  useEffect(() => onNotice(setNotice), []);
  const { pathname, search, hash, state, key } = useLocation();
  const navigate = useNavigate();
  const initialEntry = useRef(key);
  const atInitialEntry = initialEntry.current === key;
  useEffect(() => {
    if (!atInitialEntry || (state?.screenTour !== true && state?.learnerTour !== true)) return;
    const { screenTour: _screen, learnerTour: _home, ...rest } = state;
    navigate(pathname + search + hash, { replace: true, state: rest });
  }, [atInitialEntry, hash, navigate, pathname, search, state]);
  const [guidanceEntry, setGuidanceEntry] = useState(firstGuidance ? key : null);
  const autoGuidance = guidanceEntry === key;
  useEffect(() => {
    if (!autoGuidance) setGuidanceEntry(null);
  }, [autoGuidance]);
  const tourId = isNativeApp ? undefined : pageTourId(pathname);
  const replayPage = !atInitialEntry && state?.screenTour === true;
  const showPageTour = replayPage || autoGuidance;
  const { Component: PageTour } = useDeferredWidget(loadPageTour,
    painted && !!tourId && showPageTour, online);
  useStudyTimer();
  const t = useT();
  const lang = useUiLanguage();

  // Ngôn ngữ của trang theo giao diện (trình đọc màn hình đọc đúng giọng); nội dung học tự gắn lang="vi"
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t('appTitle');
  }, [lang, t]);

  useEffect(() => {
    bootstrapNative(() => navigate(-1)).catch((err) => console.error('[Native] Khởi tạo lỗi', err));
    // chỉ chạy một lần khi mở app
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Vết điều hướng (RAM, chỉ đường dẫn) cho màn Góp ý: màn trước + 5 đường dẫn gần nhất
  useEffect(() => recordRoute(pathname), [pathname]);

  // Mỗi lần đổi màn hình: cuộn về đầu (hành vi giống app native)
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector('.shell-main')?.scrollTo?.(0, 0);
  }, [pathname]);

  const wide = useMinWidth(591);
  const hideTabs = isFocusRoute(pathname, wide);
  const stretch = wide && (isFocusRoute(pathname) || /^\/hoi-thoai\/?$/.test(pathname));
  const wideContext = useMinWidth(811);
  const showContext = wideContext && !hideTabs && !stretch;
  const bubbleReady = useAfterFirstPaint();
  // Chấm đỏ góp ý chỉ là gợi ý: đợi lâu hơn (sau cửa sổ đo Lighthouse) để chunk + một lần gọi mạng không tranh TBT của trang chủ
  const dotReady = useAfterFirstPaint(6000);
  const { Component: NoticeBanner } = useDeferredWidget(loadNotice, !!notice, online);
  const { Component: IncomingCallHost } = useDeferredWidget(loadIncoming, painted, online);
  const { Component: FeedbackDot } = useDeferredWidget(loadFeedback, dotReady, online);
  const { Component: DesktopContext } = useDeferredWidget(loadContext, painted && showContext, online);
  const showStudyBar = hasTabStudyBar(pathname);
  const { Component: TabStudyBar } = useDeferredWidget(loadStudyBar, painted && showStudyBar, online);
  const { Component: DeferredUpdateLayer } = useDeferredWidget(loadDeferredUpdateLayer, import.meta.env.PROD, true);

  return (
    <div className={hideTabs ? 'shell' : `shell has-tabs${stretch ? ' no-context' : ''}`}>
      {!online && (
        <div className="offline-banner" role="status">
          {t('offline')}
        </div>
      )}

      {notice && NoticeBanner && <NoticeBanner notice={notice} />}

      {/* Nhắc/ép cập nhật (dự án 8): trước <main> để dải offline nằm đầu trang; màn bắt buộc/thẻ là position: fixed.
          Tải giao diện đầy đủ sau lần vẽ đầu hoặc ngay khi đã biết cần chặn. */}
      {DeferredUpdateLayer && <DeferredUpdateLayer ready={bubbleReady} online={online} pathname={pathname} />}

      <main className={hideTabs ? 'shell-main focus' : 'shell-main'}>
        {showStudyBar && <div className="tab-study flex bg-surface">{TabStudyBar && <TabStudyBar countReady={dotReady && online} />}</div>}
        <ScreenErrorBoundary resetKey={pathname}>
          <Suspense fallback={<ScreenLoading />}>
            <Routes>
              <Route path="/" element={<Home painted={painted} bubbleReady={bubbleReady} online={online}
                autoGuidance={autoGuidance} replayRequested={!atInitialEntry && state?.learnerTour === true} />} />
              {SCREENS.map(({ path, Component }) => (
                <Route key={path} path={path} element={<Component />} />
              ))}
              {legacyRoutes}
              <Route path="*" element={<Home painted={painted} />} />
            </Routes>
          </Suspense>
        </ScreenErrorBoundary>
      </main>

      {!hideTabs && <TabBar online={online} />}
      {showContext && DesktopContext && <DesktopContext />}
      {IncomingCallHost && <IncomingCallHost />}
      {FeedbackDot && <FeedbackDot />}
      {painted && tourId && PageTour && <PageTour key={pathname + search} id={tourId} automatic={autoGuidance} replay={replayPage} />}
    </div>
  );
}

export default App;
