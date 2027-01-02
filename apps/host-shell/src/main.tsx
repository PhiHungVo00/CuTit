import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

// Font tự host (latin + vietnamese, 400/800; class 600/700 dùng 800): khai báo trong styles/fonts.css
// với unicode-range đúng và font-display: optional (không đổi font giữa chừng => không tính lại bố cục)
import './styles/fonts.css';
import './styles/app.css';

import { App } from './App';
import { loaderOf } from './routes';
import { isNativeApp } from './native/bootstrap';
import { ThemeProvider } from './theme/ThemeContext';
import { configureGateway } from '@vietlearning/api-client/config';
import { startAudioOnFirstGesture, startAudioWhenIdle } from './audio/lazyAudio';
import { detectChannel } from './update/channel';
import { reportError } from './monitoring/reportError';
import { claimFirstGuidance } from './shell/welcomeFlag';

const firstGuidanceReady = claimFirstGuidance();

// Tài khoản khách + đồng bộ: chunk lười, chỉ tải khi cần token hoặc sau lần vẽ đầu
const account = () => import('./account/bootstrap');
// Kiểm/nhắc cập nhật: chunk lười, chỉ cần sau lần vẽ đầu (hoặc khi Gateway trả 426)
const loadUpdates = () => import('./update/loadUpdates');

// Báo lỗi (Sentry): gói đầu chỉ có hai bộ nghe; SDK là chunk lười, CHỈ tải khi có lỗi nên không tốn gì khi app chạy tốt.
if (import.meta.env.VITE_SENTRY_DSN) {
  addEventListener('error', (e) => reportError(e.error, 'window'));
  addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'));
}

// Một nơi duy nhất cấu hình Gateway cho mọi màn hình (URL nhúng lúc build, KHÔNG có secret).
// Token: tài khoản khách tạo lười ở lần gọi Gateway đầu tiên; 401 => làm mới phiên rồi gửi lại một lần.
configureGateway({
  baseUrl: import.meta.env.VITE_GATEWAY_URL ?? 'http://localhost:4000',
  timeoutMs: 10_000,
  getToken: async () => (await account()).session().getToken(),
  onUnauthorized: async () => (await account()).session().handleUnauthorized(),
  // Dự án 8: gửi số build + kênh để Gateway chặn bản quá cũ (426). Bản dev không gửi header.
  // 426 ⇒ mô-đun cập nhật (chunk lười) hiện màn bắt buộc; hàm này chỉ là cái móc nhỏ.
  ...(import.meta.env.PROD
    ? {
        appBuild: Number(import.meta.env.VITE_APP_BUILD),
        appChannel: detectChannel(),
        onUpdateRequired: (info: { minBuild: number; channel: 'web' | 'play' | 'apk' }) => {
          void loadUpdates().then((m) => m.reportUpdateRequired(info)).catch(() => undefined);
        }
      }
    : {})
});

// Âm thanh: cài đặt theo máy (deviceSettings) là nguồn duy nhất; Cài đặt chỉ ghi slice, host phản ứng.
// Trình duyệt chỉ cho phát sau cử chỉ ⇒ web nạp lười + mở khóa ở lần chạm đầu tiên (nhạc nền bắt đầu từ đó).
// App native: WebView Capacitor cho tự phát ⇒ mở khóa sau khi màn đầu vẽ xong và luồng chính rảnh.
startAudioOnFirstGesture();

// Chỉ app Capacitor cần font-display: swap. Nạp song song với màn đầu rồi áp dụng trước khi render.
const nativeFontsReady = isNativeApp
  ? import('./styles/nativeFonts')
      .then(({ applySwapFontsForNativeApp }) => applySwapFontsForNativeApp())
      .catch((err) => console.warn('[Native] Không nạp được cấu hình font', err))
  : undefined;

/** Hai bước đều chạy ngay và không giữ khung ứng dụng nếu quá thời hạn chờ riêng. */
const atMost = (work: Promise<unknown>, ms: number) =>
  Promise.race([work.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))]);
const initialLoad = loaderOf(window.location.pathname);

// Chờ chunk màn đầu (tối đa 1 s) rồi mới render: màn vẽ thẳng nội dung, không qua khung chờ Suspense — React 18
// giữ nội dung thêm ~300–500 ms sau khi khung chờ đã hiện (xem lazyScreen trong routes.tsx). Mạng quá chậm/lỗi
// => hết 1 s vẫn render như cũ (khung chờ + tải tiếp).
const firstScreen = initialLoad && atMost(initialLoad(), 1000);
// Nạp gói nội dung đã tải (chunk lười) trước khi vẽ màn học; chờ tối đa 800 ms, quá thì dùng bản mang sẵn.
// Chưa có manifest trong Cache Storage (người dùng mới) thì không tải chunk boot: bản mang sẵn dùng ngay.
// Kiểm tra trong chunk khóa nhỏ nạp động để khóa Cache Storage + chunk boot không phình gói đầu.
const contentReady = atMost(import('./content/cacheKeys').then((m) => m.bootIfStored()), 800);

// Từ trang giới thiệu (?lang=vi|en): đặt ngôn ngữ trước lần vẽ đầu để không nháy chữ.
const landingLanguage = location.search.includes('lang=') && atMost(import('./landingLanguage'), 1000);

const readyToRender = Promise.all([firstGuidanceReady, firstScreen, contentReady, nativeFontsReady, landingLanguage]);
void readyToRender.then(([firstGuidance]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ThemeProvider>
        {/* Giữ hành vi v6: tắt startTransition để fallback Suspense hiện ngay khi tải chunk lười */}
        <BrowserRouter useTransitions={false}>
          <App firstGuidance={firstGuidance} />
        </BrowserRouter>
      </ThemeProvider>
    </StrictMode>
  );
  startAudioWhenIdle();
});

// Việc nền chạy sau khi trang tải xong VÀ màn đầu đã vẽ một khung. Sự kiện load có thể đến trước lần vẽ đầu
// (màn Học còn chờ chunk lộ trình và dữ liệu khóa học), khi đó việc nền sẽ tranh mạng và CPU với màn đầu.
const afterFirstPaint = (fn: () => void) =>
  void readyToRender.then(() => {
    const run = () => requestAnimationFrame(() => setTimeout(fn));
    document.readyState === 'complete' ? run() : addEventListener('load', run);
  });

// Hàng đợi đồng bộ local-first: không tranh lần vẽ đầu
afterFirstPaint(() => void account().then((m) => m.startAccountSync()));

// Mô-đun cập nhật (dự án 8) nạp lười sau khi trang tải xong và màn đầu đã vẽ: kiểm phiên bản mọi kênh; kênh web còn đăng ký
// Service Worker (chế độ hỏi trước khi tải lại). Trong app Capacitor không có SW: file đã nằm trong gói cài đặt.
if (import.meta.env.PROD) {
  afterFirstPaint(() => void loadUpdates().then((m) => m.bootUpdates()).catch(() => undefined));
}
