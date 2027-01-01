import {
  configureGateway,
  GatewayRequestError,
  type KeyValue,
} from '@vietlearning/api-client';
import {
  getNativeAuthSession,
  setGoogleIdTokenProvider,
  type SignInResult,
} from '@vietlearning/api-client/session-native';
import {
  AuthErrorCode,
  type AuthProvider,
  type AuthRegisterResponse,
  type AuthSignedIn,
} from '@vietlearning/contracts/api';
import { getUiLanguage } from '../i18n';
import { gatewayUrl } from '../networkUrls';
import { APP_CHANNEL, getAppBuild } from '../update/appInfo';
import { notifyUpdateRequired } from '../update/bridge';
import { installAppNetworkHeaders } from '../update/networkHeaders';
import { isGoogleSignInAvailable, requestGoogleIdToken } from './googleSignIn';
import { authStorage } from './storage';

export { isGoogleSignInAvailable };

export interface AuthUser {
  userId: string;
  kind: 'guest' | 'account';
  recoveryCode: string | null;
  providers: AuthProvider[];
}

const accountLockedListeners = new Set<() => void>();

export function onAccountLocked(listener: () => void) {
  accountLockedListeners.add(listener);
  return () => { accountLockedListeners.delete(listener); };
}

/** Lỗi đã chuẩn hoá, message tiếng Việt ngắn để hiển thị thẳng cho người dùng. */
export class AuthError extends Error {
  readonly code?: string;
  readonly status?: number;
  readonly kind?: string;

  constructor(message: string, info?: { code?: string; status?: number; kind?: string }) {
    super(message);
    this.name = 'AuthError';
    this.code = info?.code;
    this.status = info?.status;
    this.kind = info?.kind;
  }
}

// Cùng chữ với `apps/mfe-learner/src/account/i18n.ts` của web.
const GENERIC = { vi: 'Chưa làm được. Bạn thử lại sau nhé.', en: 'That did not work. Please try again later.' };
const ERROR_BY_CODE: Record<string, { vi: string; en: string }> = {
  invalid_credentials: { vi: 'Tên đăng nhập hoặc mật khẩu không đúng.', en: 'The username or password is not correct.' },
  username_taken: { vi: 'Tên đăng nhập này đã có người dùng. Hãy chọn tên khác.', en: 'This username is already taken. Please choose another.' },
  weak_password: { vi: 'Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Bạn hãy chọn mật khẩu khác.', en: 'This password is too common or matches your username. Please choose a different password.' },
  rate_limited: { vi: 'Bạn thử hơi nhiều lần. Đợi một lát rồi thử lại nhé.', en: 'Too many tries. Wait a moment and try again.' },
  quota_exceeded: { vi: 'Bạn đã hết lượt sử dụng hôm nay.', en: 'You reached today’s limit.' },
  account_locked: { vi: 'Tài khoản này đang bị khóa.', en: 'This account is locked.' },
  account_pending_deletion: { vi: 'Tài khoản này đang chờ xóa. Hãy đăng nhập bằng tên đăng nhập hoặc khôi phục ở máy kia.', en: 'This account is waiting to be deleted. Sign in with the username, or restore it on the other device.' },
  account_deleted_local_cleanup: { vi: 'Máy chủ đã ghi nhận xóa tài khoản. Một phần dữ liệu trên máy chưa dọn được và vẫn bị khóa; không mở lại dữ liệu đó.', en: 'The server confirmed deletion. Some local data could not be removed and remains locked.' },
  account_deleted: { vi: 'Tài khoản đã bị xóa.', en: 'This account has been deleted.' },
  account_upgraded: { vi: 'Phiên khách đã được nâng cấp, hãy đăng nhập lại.', en: 'This guest session was upgraded. Please sign in again.' },
  account_merged: { vi: 'Tài khoản đã được gộp ở thiết bị khác, hãy đăng nhập lại.', en: 'This account was merged on another device. Please sign in again.' },
  identity_in_use: { vi: 'Tài khoản Google này đã thuộc về một tài khoản khác.', en: 'This Google account already belongs to another account.' },
  merge_ticket_invalid: { vi: 'Phiên gộp đã hết hạn. Hãy đăng nhập lại.', en: 'The merge session expired. Please sign in again.' },
  signed_out: { vi: 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.', en: 'Your session expired. Please sign in again.' },
  invalid_token: { vi: 'Phiên đăng nhập không hợp lệ, hãy đăng nhập lại.', en: 'Invalid session. Please sign in again.' },
  invalid_recovery_code: { vi: 'Mã khôi phục không đúng.', en: 'That recovery code is incorrect.' },
  password_required: { vi: 'Tài khoản chưa có mật khẩu.', en: 'This account does not have a password yet.' },
  provider_unavailable: { vi: 'Tính năng đang tạm ngưng, vui lòng thử lại sau.', en: 'This feature is temporarily unavailable. Please try again later.' },
  [AuthErrorCode.registrationClosed]: {
    vi: 'Tạm đóng đăng ký tài khoản mới. Bạn vẫn dùng được tài khoản cũ, tài khoản khách và mã khôi phục.',
    en: 'New account registration is temporarily closed. Existing accounts, guest mode, and recovery codes still work as usual.',
  },
};

/** Đổi lỗi bất kỳ (thường là GatewayRequestError) thành AuthError có thông báo theo ngôn ngữ giao diện. */
export function authErrorMessage(err: unknown): string {
  return toAuthError(err).message;
}

function toAuthError(err: unknown): AuthError {
  const en = getUiLanguage() === 'en';
  if (err instanceof AuthError) return err;
  if (err instanceof GatewayRequestError) {
    const code = err.code;
    const byCode = code ? ERROR_BY_CODE[code] : undefined;
    if (byCode) return new AuthError(en ? byCode.en : byCode.vi, { code, status: err.status, kind: err.kind });
    const kind = err.kind;
    if (kind === 'offline') {
      return new AuthError(en ? 'No internet connection. Please try again when you are online.' : 'Không có kết nối mạng. Hãy thử lại khi có mạng.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'timeout') {
      return new AuthError(en ? 'No internet connection. Please try again when you are online.' : 'Không có kết nối mạng. Hãy thử lại khi có mạng.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'unauthorized') {
      return new AuthError(en ? 'Your session expired. Please sign in again.' : 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'quota') {
      return new AuthError(en ? 'Too many tries. Wait a moment and try again.' : 'Bạn thử hơi nhiều lần. Đợi một lát rồi thử lại nhé.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'invalid-request') {
      return new AuthError(en ? 'Invalid request data.' : 'Dữ liệu gửi lên chưa hợp lệ.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'contract') {
      return new AuthError(en ? GENERIC.en : GENERIC.vi, {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'unavailable') {
      return new AuthError(en ? GENERIC.en : GENERIC.vi, {
        code,
        status: err.status,
        kind,
      });
    }
    return new AuthError(en ? GENERIC.en : GENERIC.vi, {
      code,
      status: err.status,
      kind,
    });
  }
  if (
    err instanceof Error &&
    (err as { code?: string }).code === 'E_SECURE_STORAGE_RESET'
  ) {
    return new AuthError(en ? 'Stored session was reset. Please sign in again.' : 'Phiên lưu trên máy bị lỗi, hãy đăng nhập lại.', {
      code: 'E_SECURE_STORAGE_RESET',
    });
  }
  return new AuthError(en ? GENERIC.en : GENERIC.vi);
}

/** Cấu hình Gateway + kho phiên; gọi lại được khi đổi mạng/môi trường. */
export function configureAuth(options?: { baseUrl?: string; storage?: KeyValue }): void {
  const resolvedBaseUrl = gatewayUrl(options?.baseUrl);
  const build = getAppBuild();
  configureGateway({
    baseUrl: resolvedBaseUrl,
    storage: options?.storage ?? authStorage,
    getToken: () => session.getToken(),
    onUnauthorized: () => session.handleUnauthorized(),
    onAccountLocked: () => accountLockedListeners.forEach(listener => listener()),
    ...(build > 0 ? { appBuild: build, appChannel: APP_CHANNEL as never } : {}),
    onUpdateRequired: info => notifyUpdateRequired(info),
  });
  installAppNetworkHeaders({
    getBaseUrl: () => gatewayUrl(options?.baseUrl),
    getBuild: getAppBuild,
    onUpdateRequired: info => notifyUpdateRequired(info),
  });
}

export const session = getNativeAuthSession();
// Lazy to avoid loading owner-scoped stores before the migration entry gate.
// The shared hook fires only after a verified same-owner server deletion.
session.onConfirmedOwnerDeletion(ctx => import('./ownerDeletionCleanup').then(m=>m.confirmAndClearOwnerDeletion(ctx)));
session.onUserChange(event=>{
  if((event.reason==='deleted'||event.reason==='remote-deleted')&&event.deletedOwnerId)
    void import('./ownerDeletionCleanup').then(m=>m.markOwnerCredentialCleared(event.deletedOwnerId!)).catch(()=>undefined);
});
setGoogleIdTokenProvider(isGoogleSignInAvailable() ? requestGoogleIdToken : undefined);
configureAuth();

/** Đăng nhập/liên kết bằng Google (Android Credential Manager + nonce một lần từ Gateway). */
export async function signInWithGoogle(): Promise<SignInResult> {
  try {
    return await session.signInWithGoogle();
  } catch (err) {
    throw toAuthError(err);
  }
}

/** Gộp hoặc bỏ tiến độ khách trên máy sau khi Google trả `needs_merge`. */
export async function mergeAccount(
  mergeTicket: string,
  strategy: 'merge' | 'discard_device',
): Promise<AuthSignedIn> {
  try {
    return await session.merge(mergeTicket, strategy);
  } catch (err) {
    throw toAuthError(err);
  }
}

/** Đăng ký tài khoản (nếu đang là khách thì nâng cấp giữ nguyên userId). */
export async function register(username: string, password: string): Promise<AuthRegisterResponse> {
  try {
    return await session.register(username, password);
  } catch (err) {
    throw toAuthError(err);
  }
}

/** Đăng nhập bằng tên đăng nhập/mật khẩu. */
export async function login(username: string, password: string): Promise<AuthSignedIn> {
  try {
    return await session.login(username, password);
  } catch (err) {
    throw toAuthError(err);
  }
}

/** Đăng xuất; everywhere=true thu hồi phiên trên mọi thiết bị. */
export async function logout(everywhere = false): Promise<void> {
  try {
    await session.logout(everywhere);
  } catch (err) {
    throw toAuthError(err);
  }
}

/** Thông tin phiên đang lưu trên máy (không gọi mạng); null nếu chưa có phiên. */
export async function currentUser(): Promise<AuthUser | null> {
  try {
    return await session.info();
  } catch (err) {
    throw toAuthError(err);
  }
}

/**
 * Gọi API cần Bearer (GET /v1/me/identities) để kiểm token còn dùng được.
 * Trả true nếu gọi thành công; lỗi được chuẩn hoá thành AuthError tiếng Việt.
 */
export async function checkAuth(): Promise<boolean> {
  try {
    await session.identities();
    return true;
  } catch (err) {
    throw toAuthError(err);
  }
}
