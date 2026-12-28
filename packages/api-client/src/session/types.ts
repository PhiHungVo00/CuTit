/** Kiểu của phiên người dùng (`../session.ts`) */
import type { AuthProvider, AuthRegisterResponse, AuthSignedIn } from '@vietlearning/contracts/api';
import type { KeyValue } from '../index.js';

export interface StoredAuth {
  userId: string;
  refreshToken: string;
  /** dạng XXXX-XXXX-XXXX-XXXX; null nếu máy này không biết mã (hiếm) hoặc đã nâng cấp thành tài khoản thật */
  recoveryCode: string | null;
  /** thiếu = 'guest' (bản lưu cũ trước dự án 3) */
  kind?: 'guest' | 'account';
  providers?: AuthProvider[];
}

/**
 * remote-deleted = tài khoản bị xóa ở máy khác (Gateway trả account_deleted).
 * signed-in = nâng cấp/đăng nhập tài khoản thật; merged = đã gộp tiến độ máy này vào tài khoản;
 * signed-out = đăng xuất, hoặc phiên tài khoản hỏng (không tự tạo khách; dữ liệu trên máy giữ nguyên);
 * merged-elsewhere = khách này đã gộp/nâng cấp ở máy khác (mời đăng nhập, KHÔNG xóa dữ liệu);
 * pending-deletion = vừa đăng nhập vào tài khoản đang chờ xóa (phát SAU 'signed-in'; hỏi "Khôi phục tài khoản?").
 */
export type UserChangeReason =
  | 'guest'
  | 'recovered'
  | 'deleted'
  | 'remote-deleted'
  /** Local owner scopes revoke before confirmed cleanup; only used when host registers deletion hook. */
  | 'deletion-confirmed'
  | 'signed-in'
  | 'merged'
  | 'signed-out'
  | 'merged-elsewhere'
  | 'pending-deletion'
  /** cùng tài khoản: vừa đổi mật khẩu, Gateway đã thu hồi mọi phiên cũ và xóa mọi push token */
  | 'password-changed';
export interface UserChange {
  reason: UserChangeReason;
  /** null khi tài khoản vừa bị xóa / đăng xuất */
  userId: string | null;
  /** Exact owner confirmed deleted; provided when host registered cleanup hook. */
  deletedOwnerId?: string;
}

/** Kết quả Google: xong, hoặc cần người dùng chọn gộp (vé sống 10 phút) */
export type SignInResult =
  | ({ status: 'signed_in' } & Omit<AuthSignedIn, 'status'>)
  | { status: 'needs_merge'; mergeTicket: string; target: { createdAt: string; hasProgress: true } };

export type ConfirmedOwnerDeletion = {
  userId: string;
  kind: 'guest' | 'account';
  reason: 'deleted' | 'remote-deleted';
  deleteAt: string | null;
};
export type DeleteAccountResult = { deleteAt: string | null; localCleanupPending?: true };
export interface AuthSession {
  /** S4.1: toàn bộ dữ liệu của chính người đang dùng máy, dạng chữ JSON đúng như máy chủ gửi */
  exportData(): Promise<string>;
  /** Access token hợp lệ (tạo khách / làm mới nếu cần). Mất mạng => GatewayRequestError('offline') */
  getToken(): Promise<string | null>;
  /** Bearer của tài khoản đã chọn. Nếu Gateway từ chối token, chỉ bỏ đúng token đó. */
  getAccountToken(userId: string, rejectedToken?: string): Promise<string>;
  /** Bearer của đúng phiên đã chọn, gồm cả khách. */
  getUserToken(owner: { userId: string; kind: 'account' | 'guest' }, rejectedToken?: string): Promise<string>;
  /** Gateway trả 401: bỏ access token, lấy token mới. true => nên gửi lại request */
  handleUnauthorized(): Promise<boolean>;
  /** Thông tin đã lưu trên máy (không gọi mạng) */
  info(): Promise<{ userId: string; recoveryCode: string | null; kind: 'guest' | 'account'; providers: AuthProvider[] } | null>;
  /** Metadata-only exact stored owner check for a durably confirmed deletion.
   * Does not return credentials or create/refresh a session; malformed state is not absence.
   */
  hasStoredOwner(ownerId:string):Promise<boolean>;
  /** Nhập mã khôi phục trên máy mới => chuyển sang tài khoản đó */
  recover(code: string): Promise<string>;
  /**
   * Xóa tài khoản trên server rồi xóa phiên trên máy. mode 'grace' = khóa ngay, xóa hẳn sau 30 ngày (khôi phục được);
   * 'now' (mặc định, như trước dự án 3) = xóa hẳn ngay. Trả hạn xóa (grace) hoặc null.
   */
  deleteAccount(mode?: 'grace' | 'now', expectedOwner?: { userId: string; kind: 'guest' | 'account' }): Promise<DeleteAccountResult>;
  /** Only after an actual same-owner acknowledged deletion, before local credential removal.
   * Failure never restores the revoked session; host must preserve unresolved data/marker.
   * Not called for ordinary logout, expired sessions, unknown errors or wrong owners.
   */
  onConfirmedOwnerDeletion(cb: (deletion: ConfirmedOwnerDeletion) => Promise<void>): () => void;
  /** Tên đăng nhập/mật khẩu. Đang là khách => nâng cấp chính khách đó (giữ userId). backupCode chỉ hiện một lần */
  register(username: string, password: string): Promise<AuthRegisterResponse>;
  login(username: string, password: string): Promise<AuthSignedIn>;
  /** Google: đang là khách => liên kết/nâng cấp (có thể needs_merge); chưa có phiên => đăng nhập */
  signInWithGoogle(): Promise<SignInResult>;
  merge(mergeTicket: string, strategy: 'merge' | 'discard_device'): Promise<AuthSignedIn>;
  /** Khôi phục tài khoản đang chờ xóa (sau khi đăng nhập có `restorable`). Token giữ nguyên; server chỉ bỏ hạn xóa */
  restore(): Promise<void>;
  /** Quên mật khẩu (luôn thành công về mặt hiển thị: server không lộ tài khoản có hay không). Không cần phiên */
  forgotPassword(usernameOrEmail: string): Promise<void>;
  /** Đặt lại bằng mã 6 số gửi qua email. Sai/hết hạn đều `otp_invalid` (server cố ý không phân biệt) */
  resetPasswordWithEmail(usernameOrEmail: string, code: string, newPassword: string): Promise<void>;
  /** Đặt lại bằng mã dự phòng; trả mã dự phòng MỚI (hiện một lần) */
  resetPasswordWithBackup(username: string, backupCode: string, newPassword: string): Promise<{ backupCode: string }>;
  /** Đổi mật khẩu: server thu hồi mọi phiên khác và cấp token mới cho máy này (được lưu lại) */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  /** Gắn email: gửi mã 6 số (đòi mật khẩu hiện tại). MAIL_PROVIDER=none => lỗi `provider_unavailable` */
  startEmailLink(email: string, currentPassword: string): Promise<void>;
  verifyEmailLink(email: string, code: string): Promise<Array<{ id: string; provider: AuthProvider; display: string }>>;
  /** Tạo mã dự phòng mới (mã cũ hết hiệu lực; đòi mật khẩu hiện tại) */
  rotateBackupCode(currentPassword: string): Promise<{ backupCode: string }>;
  removeIdentity(id: string): Promise<Array<{ id: string; provider: AuthProvider; display: string }>>;
  /** Lý do phiên đang bị chặn (trong RAM): đăng nhập lại là lối ra. null = không chặn */
  blockedReason(): 'signed_out' | 'merged_elsewhere' | null;
  /** Thu hồi refresh token rồi xóa phiên; offline => ném 'offline' và GIỮ phiên (đăng xuất chờ mạng do tầng đồng bộ lo) */
  logout(everywhere?: boolean): Promise<void>;
  identities(): Promise<Array<{ id: string; provider: AuthProvider; display: string }>>;
  onUserChange(cb: (e: UserChange) => void): () => void;
  /**
   * Móc chạy TRƯỚC khi đăng xuất / xóa tài khoản (còn phiên để gọi Gateway), vd. xóa token thiết bị của thông báo đẩy.
   * Lỗi hoặc quá 3 giây ⇒ bỏ qua, KHÔNG chặn đăng xuất. Trả hàm hủy đăng ký.
   */
  onBeforeEnd(cb: () => Promise<void>): () => void;
}

export interface SessionOptions {
  storage?: KeyValue;
  baseUrl?: () => string;
  now?: () => number;
  /** Lấy ID token Google theo nonce (Host nối với `@vietlearning/native`). Thiếu => lỗi 'google_not_configured' */
  getGoogleIdToken?: (nonce: string) => Promise<string>;
  /** Khóa liên tab cho bước làm mới token (mặc định `navigator.locks`; `null` = tắt, dùng cho test cô lập) */
  locks?: { request<R>(name: string, cb: () => Promise<R>): Promise<R> } | null;
}
