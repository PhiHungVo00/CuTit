import type { AuthSession } from '@vietlearning/api-client/session';
import type { SyncEngine } from '@vietlearning/state/sync';
import { learnerStore } from '@vietlearning/state';
import { progressStore, totalXp } from '@vietlearning/state/progress';
import { beginGoogleSignIn, isGoogleSignInAvailable } from '@vietlearning/native';

/** Phụ thuộc nạp lười (chunk riêng) — test tiêm bản giả. */
export interface AuthDeps {
  session(): Promise<AuthSession>;
  engine(): Promise<SyncEngine | null>;
  /** Có OAuth client Google chưa (biến build). Chưa có => ẩn nút Google, app không sập */
  googleAvailable(): boolean;
  /** Phải gọi ngay trong cú bấm, trả hàm đóng cửa sổ */
  beginGoogleSignIn(): () => void;
  /** Cho phép UI email theo biến build VITE_MAIL_RESET=1 (mặc định tắt), không phải bằng chứng Gateway gửi được. */
  mailReset(): boolean;
  /** Tín hiệu cấu hình khôi phục qua email từ Gateway, không đăng nhập / gửi thư. */
  emailResetAvailable(signal: AbortSignal): Promise<boolean>;
  /** Trạng thái mở/đóng đăng ký tài khoản mật khẩu mới từ Gateway (Gateway cũ/lỗi => true). */
  passwordRegistrationOpen?(signal: AbortSignal): Promise<boolean>;
  /** Máy này có tiến độ học chưa đồng bộ vào tài khoản nào (để hỏi gộp/thay khi đăng nhập) */
  hasLocalProgress(): boolean;
}

export function localProgressExists(): boolean {
  const l = learnerStore.getState();
  const p = progressStore.getState();
  // Không tính `activity` (giây học): bộ đếm giờ ghi cả khi chỉ mở màn, nên máy nào cũng "có tiến độ" sau ít phút
  return Object.keys(l.srs).length > 0 || l.attempts.length > 0 || p.lessonsDone > 0 || totalXp(p.xpByDay) > 0;
}

export const defaultDeps: AuthDeps = {
  session: () => import('@vietlearning/api-client/session').then((m) => m.getAuthSession()),
  engine: () => import('@vietlearning/state/sync').then((m) => m.getSyncEngine()),
  googleAvailable: isGoogleSignInAvailable,
  beginGoogleSignIn,
  mailReset: () => (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_MAIL_RESET === '1',
  emailResetAvailable: (signal) => import('@vietlearning/api-client/session').then((m) => m.fetchEmailResetAvailable(signal)),
  passwordRegistrationOpen: (signal) => import('@vietlearning/api-client/session').then((m) => m.fetchPasswordRegistrationOpen(signal)),
  hasLocalProgress: localProgressExists
};
