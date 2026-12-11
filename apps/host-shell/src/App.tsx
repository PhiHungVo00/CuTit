import { Suspense, useEffect, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { bootstrapNative } from './native/bootstrap';
import { SCREENS } from './routes';
import { t as tShell, useT } from './i18n';
import { useUiLanguage } from '@vietlearning/state';
import { Home } from './screens/hoc/Home';
import { legacyRoutes } from './screens/chung/LegacyRedirects';
import { TabBar } from './shell/TabBar';
import { useWideContext } from './shell/useWideContext';
import { isFocusRoute } from './shell/navMap';
import { ScreenErrorBoundary } from './components/ScreenErrorBoundary';
import { useStudyTimer } from './study/useStudyTimer';
import { onNotice, readNotice } from './notice/notice';
import { recordRoute } from './shell/routeTrail';
import { useDeferredWidget } from './components/useDeferredWidget';
import { DeferredUpdateLayer } from './update/DeferredUpdateLayer';

const loadNotice = () => import('./notice/NoticeBanner');
// Chấm đỏ "có lời nhắn chưa đọc" trên tab Hồ sơ (Góp ý): chunk lười, hỏi Gateway sau lần vẽ đầu
const loadFeedback = () => import('./shell/FeedbackDot');
// Cột phải "nhịp học hôm nay" của màn rộng: chunk lười, chỉ tải khi viewport ≥ 811px
const loadContext = () => import('./shell/DesktopContext');

function useWide(minPx: number): boolean {
  const q = `(min-width: ${minPx}px)`;
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return wide;
}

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

export function App() {
  const online = useOnline();
  const [notice, setNotice] = useState(readNotice);
  useEffect(() => onNotice(setNotice), []);
  const { pathname } = useLocation();
  const navigate = useNavigate();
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
    document.querySelector('.shell-main')?.scrollTo(0, 0);
  }, [pathname]);

  const wide = useWide(591);
  const hideTabs = isFocusRoute(pathname, wide);
  const stretch = wide && !hideTabs && (isFocusRoute(pathname) || /^\/hoi-thoai\/?$/.test(pathname));
  const wideContext = useWideContext();
  const showContext = wideContext && !hideTabs && !stretch;
  const bubbleReady = useAfterFirstPaint();
  // Chấm đỏ góp ý chỉ là gợi ý: đợi lâu hơn (sau cửa sổ đo Lighthouse) để chunk + một lần gọi mạng không tranh TBT của trang chủ
  const dotReady = useAfterFirstPaint(6000);
  const { Component: NoticeBanner } = useDeferredWidget(loadNotice, !!notice, online);
  const { Component: FeedbackDot } = useDeferredWidget(loadFeedback, dotReady, online);
  const { Component: DesktopContext } = useDeferredWidget(loadContext, showContext, online);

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
      {import.meta.env.PROD && <DeferredUpdateLayer ready={bubbleReady} online={online} pathname={pathname} />}

      <main className={hideTabs ? 'shell-main focus' : 'shell-main'}>
        <ScreenErrorBoundary resetKey={pathname}>
          <Suspense fallback={<ScreenLoading />}>
            <Routes>
              <Route path="/" element={<Home />} />
              {SCREENS.map(({ path, Component }) => (
                <Route key={path} path={path} element={<Component />} />
              ))}
              {legacyRoutes}
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </ScreenErrorBoundary>
      </main>

      {!hideTabs && <TabBar />}
      {showContext && DesktopContext && <DesktopContext />}
      {FeedbackDot && <FeedbackDot online={online} />}
    </div>
  );
}

export default App;
