import { createElement, lazy, type ComponentType, type FunctionComponent } from 'react';

/**
 * Registry màn hình của Host Shell (ghép lúc build).
 *
 * Mỗi remote MFE vẫn là một package độc lập; Host chỉ import điểm vào công khai của nó qua
 * dynamic import(), nên Vite tách mỗi màn hình thành một chunk riêng và chỉ tải khi người dùng
 * mở màn hình đó. Không có remoteEntry.js tải lúc chạy => không waterfall, chạy được offline
 * và đóng gói Capacitor bình thường.
 */
type Loader<P extends {} = {}> = () => Promise<{ default: ComponentType<P> }>;

/**
 * lazy() nhưng NHỚ module đã tải: lần render sau khi chunk đã về thì vẽ thẳng component, KHÔNG suspend.
 * Vì sao: React 18 “throttle” việc hiện nội dung Suspense — khung chờ đã vẽ thì nội dung thật bị giữ thêm
 * ~300–500 ms (chống nhấp nháy). Mở thẳng một màn (deep link) vì thế luôn trễ cố định ~325 ms (Lighthouse:
 * “element render delay”), đẩy LCP /xung-ho, /phat-am quá 2,5 s. main.tsx chờ chunk màn đầu rồi mới render
 * => không vẽ khung chờ => không bị throttle. Chuyển màn trong app vẫn như cũ (chưa tải thì suspend).
 */
export function lazyScreen<P extends {} = {}>(load: Loader<P>): { load: Loader<P>; Component: ComponentType<P> } {
  let mod: { default: ComponentType<P> } | undefined;
  const loadAndKeep: Loader<P> = () => load().then((m) => (mod = m));
  const Lazy = lazy(loadAndKeep);
  const Component: ComponentType<P> = (props) =>
    createElement((mod ? mod.default : Lazy) as FunctionComponent<P>, props);
  return { load: loadAndKeep, Component };
}

interface ScreenRoute {
  path: string;
  load: Loader;
  Component: ComponentType;
}
const screen = (path: string, load: Loader): ScreenRoute => ({ path, ...lazyScreen(load) });

/** Dự án 5a: Góp ý / Báo lỗi (mfe-learner) — mở từ Hồ sơ hoặc nút "Báo lỗi" của màn lỗi; hai đường dẫn dùng chung một chunk */
const loadFeedback = () => import('./screens/ho-so/FeedbackRoute');
const loadSettings = () => import('./screens/ho-so/SettingsRoute');
const loadSocial = () => import('./screens/ban-be/SocialRoute');
// Điều khoản, tình trạng dịch vụ, tài khoản bị khóa: chung một chunk
const loadPages = () => import('./screens/pages/PagesRoute');
export const SCREENS: ScreenRoute[] = [
  screen('/xung-ho', () => import('./screens/hoc/HonorificScreen')),
  screen('/van-hoa', () => import('./screens/hoc/CultureRoute')),
  screen('/hoi-thoai', () => import('./screens/cu-tit/ChatRoute')),
  screen('/nhap-vai', () => import('./screens/cu-tit/RoleplayRoute')),
  screen('/phat-am', () => import('./screens/luyen-tap/ToneLabRoute')),
  screen('/phuong-ngu', () => import('./screens/hoc/DialectRoute')),
  screen('/luyen-tap', () => import('./screens/luyen-tap/DrillRoute')),
  screen('/ghep-cau', () => import('./screens/luyen-tap/SentenceRoute')),
  screen('/ho-so', () => import('./screens/ho-so/ProfileRoute')),
  screen('/ho-so/ten-hien-thi', () => import('./screens/ho-so/DisplayNameRoute')),
  screen('/ho-so/nhan-vat', () => import('./screens/ho-so/AvatarStudioRoute')),
  screen('/tro-giup', () => import('./screens/ho-so/HelpRoute')),
  screen('/huong-dan', () => import('./screens/ho-so/LearnerGuideRoute')),
  screen('/thong-bao', () => import('./screens/thong-bao/NotificationsRoute')),
  screen('/bat-dau', () => import('./screens/ho-so/OnboardingRoute')),
  screen('/bai-hoc/:lessonId', () => import('./screens/hoc/LessonRoute')),
  screen('/kiem-tra/:unitId', () => import('./screens/hoc/TestOutRoute')),
  screen('/goi-thoai', () => import('./screens/cu-tit/CallRoute')),
  screen('/on-tap', () => import('./screens/luyen-tap/ReviewRoute')),
  ...(import.meta.env.VITE_DAILY_QUEST_PREVIEW === 'true'
    ? [screen('/on-tap/nhiem-vu', () => import('./screens/luyen-tap/DailyQuestReviewRoute'))] : []),
  screen('/luyen-tap-chung', () => import('./screens/luyen-tap/PracticeHub')),
  // Tiến độ chi tiết (M9: thống kê, ôn thẻ SM-2, 7 ngày, độ chính xác) — mở từ một dòng của tab Hồ sơ
  screen('/tien-do', () => import('./screens/ho-so/ProgressRoute')),
  screen('/ban-be', () => import('./screens/ban-be/FriendsRoute')),
  screen('/thi-dua', () => import('./screens/ban-be/CompeteRoute')),
  // Dự án 4 (mfe-social), nạp lười, KHÔNG vào gói đầu. Một chunk SocialRoute cho /tin-nhan, /tin-nhan/:id, /ban-be/tim, /moi, /moi/:code;
  // /goi/:callId = màn gọi bạn bè: cùng cổng SocialRoute, nhưng mã gọi (WebRTC) là chunk lười RIÊNG do SocialRoute nạp khi cần (Task 15).
  screen('/tin-nhan/*', loadSocial),
  screen('/ban-be/tim', loadSocial),
  screen('/moi/*', loadSocial),
  screen('/goi/:callId', loadSocial),
  // Dự án 3: đăng nhập/đăng ký (mfe-learner); mở từ Hồ sơ, thẻ mời và Cài đặt › Tài khoản
  screen('/dang-nhap', () => import('./screens/ho-so/AuthRoute')),
  screen('/gop-y', loadFeedback),
  screen('/gop-y/cua-toi', loadFeedback),
  screen('/cai-dat', loadSettings),
  screen('/cai-dat/:nhom', loadSettings),
  screen('/quyen-rieng-tu', () => import('./screens/ho-so/PrivacyRoute')),
  // Trang công khai hướng dẫn xóa tài khoản (Google Play Data safety): không gọi Gateway.
  screen('/xoa-tai-khoan', () => import('./screens/ho-so/DeleteAccountInfoRoute')),
  screen('/dieu-khoan', loadPages),
  screen('/tinh-trang', loadPages),
  screen('/tai-khoan-bi-khoa', loadPages),
  screen('/phong-thanh', () => import('./screens/luyen-tap/ToneGymRoute'))
];

/**
 * Chunk lười của màn Học ("/"). loaderOf('/') phải gọi `load` của chính lazyScreen: chỉ khi đó module mới
 * được nhớ và lần vẽ đầu không qua khung chờ.
 */
export const HOME = {
  path: lazyScreen(() => import('./screens/hoc/PathHomeRoute'))
};

const prefetched = new Set<string>();

/** Tải trước chunk của một đường dẫn (thanh tab, lối vào chính); đường không có chunk riêng bỏ qua. */
export function prefetchPath(path: string): void {
  const load = loaderOf(path);
  if (!load || prefetched.has(path)) return;
  prefetched.add(path);
  load().catch(() => prefetched.delete(path));
}

/** Tải (và nhớ) chunk của một đường dẫn; đường không có chunk riêng ⇒ undefined (chuyển cảnh không phải chờ). */
export function loaderOf(path: string): (() => Promise<unknown>) | undefined {
  if (path === '/') return HOME.path.load;
  return SCREENS.find((x) => x.path === path)?.load;
}
