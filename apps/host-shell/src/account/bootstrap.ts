/**
 * Tài khoản khách + đồng bộ (GĐ0). Nạp LƯỜI từ main.tsx (chunk riêng) để tải ban đầu không kéo Zod,
 * contract và hàng đợi đồng bộ.
 */
import { configureGateway, request } from '@vietlearning/api-client';
import { getAuthSession, setGoogleIdTokenProvider } from '@vietlearning/api-client/session';
import { SyncResponseSchema } from '@vietlearning/contracts/api';
import { configureGoogleIdentity, getGoogleIdToken, getLocalReminders } from '@vietlearning/native';
import { getSyncEngine, startSync, type SyncEngine } from '@vietlearning/state/sync';
import { isNativeApp } from '../native/bootstrap';
import { registerWebSpeechFallback } from '../audio/webSpeechFallback';
import { preferencesStore } from '../native/storage';
import { readNotice } from '../notice/notice';
import { clearNotice, showNotice } from '../notice/noticeActions';
import { startPushWiring } from '../native/pushWiring';
import { clearUnfinishedLessons } from './unfinishedLessons';

// App native: phiên lưu bằng Capacitor Preferences (đặt TRƯỚC lần dùng phiên đầu tiên — mọi lối vào
// phiên của Host đều đi qua module này). Web: localStorage (mặc định của api-client).
if (isNativeApp) configureGateway({ storage: preferencesStore });
// Web: giọng dự phòng khi trình duyệt không có giọng Việt. Đặt ở chunk lười này vì gói tải đầu đã sát ngân sách.
if (!isNativeApp) registerWebSpeechFallback();

// Đăng nhập Google: Web client ID là khóa CÔNG KHAI (không phải secret). Thiếu => nút Google ẩn, app không sập.
// Đặt ở mức module để mọi lối nạp bootstrap (khởi động đồng bộ, route /dang-nhap) đều cấu hình đủ.
configureGoogleIdentity({ webClientId: import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID });
setGoogleIdTokenProvider(getGoogleIdToken);

export const session = getAuthSession;

// Bị chủ app khóa: báo một lần mỗi lần mở app, không cắt ngang bài đang học
let lockedTold = false;
configureGateway({
  onAccountLocked: () => {
    if (lockedTold) return;
    lockedTold = true;
    showNotice('accountLocked');
  }
});

export function startAccountSync(): SyncEngine {
  const existing = getSyncEngine();
  if (existing) return existing;
  const auth = getAuthSession();
  const engine = startSync({
    transport: { push: (events) => request('/v1/sync', { method: 'POST', body: { events }, schema: SyncResponseSchema }) },
    hasAccount: async () => Boolean(await auth.info()),
    // Một đường xóa dữ liệu duy nhất (xóa ở máy này hoặc bị xóa ở máy khác): hủy luôn lịch nhắc học
    onLocalReset: () => {
      void getLocalReminders().cancelAll().catch(() => undefined);
      // Tin chờ gửi (kể cả ảnh/giọng nói chưa gửi) của tài khoản cũ cũng phải rời khỏi máy
      void import('@vietlearning/api-client/social').then((m) => m.purgeOutboxStorage()).catch(() => undefined);
      clearUnfinishedLessons();
    }
  });
  // Kéo dữ liệu máy khác về mỗi 5 phút khi app mở + mỗi lần trở lại màn hình
  engine.startPeriodicPull();
  // Đăng xuất chờ mạng sống qua lần mở lại app: callback logout chỉ nằm trong RAM nên gắn lại ở đây
  if (engine.status().signOutPending) void engine.signOut(() => auth.logout()).catch(() => undefined);
  return engine;
}

// Tài khoản bị xóa ở máy khác (Gateway trả account_deleted): xóa dữ liệu trên máy, bắt đầu như người mới.
// Đăng ký ngay khi module nạp (mọi lối lấy token đều qua đây) — kể cả khi hàng đợi chưa khởi động.
// resetLocal khóa hàng đợi NGAY (đồng bộ) nên dữ liệu cũ không kịp tải lên tài khoản khách mới.
getAuthSession().onUserChange((e) => {
  // Đăng nhập / gộp / khôi phục xong thì gỡ thông báo mời đăng nhập lại; giữ các thông báo nghiêm trọng hơn
  if (e.reason === 'signed-in' || e.reason === 'merged' || e.reason === 'recovered') {
    const notice = readNotice();
    if (notice === 'signedOut' || notice === 'mergedElsewhere') clearNotice();
    return;
  }
  // Phiên không dùng được nhưng KHÔNG xóa gì trên máy: chỉ báo và mời đăng nhập lại
  if (e.reason === 'merged-elsewhere') return showNotice('mergedElsewhere');
  // 'signed-out' cũng được phát khi người dùng chủ động đăng xuất (không chặn phiên) => chỉ báo khi phiên bị chặn
  if (e.reason === 'signed-out') {
    if (getAuthSession().blockedReason() === 'signed_out') showNotice('signedOut');
    return;
  }
  if (e.reason !== 'remote-deleted') return;
  void startAccountSync()
    .resetLocal()
    .then(() => showNotice('accountDeleted'))
    .catch((err) => console.error('[Sync] Xóa dữ liệu trên máy lỗi', err));
});

// Thông báo đẩy + deep link (Dự án 4, Task 11): chỉ app native chạy. Import TĨNH (cùng chunk lười này) thay vì thêm một
// cạnh import động: mỗi chunk mới nằm trong bản đồ preload của gói đầu và làm nó vượt ngân sách vài byte.
// Điều hướng qua lịch sử trình duyệt (BrowserRouter lắng nghe popstate).
if (isNativeApp) {
  const go = (path: string) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  void startPushWiring(go, getAuthSession()).catch(() => undefined);
}
