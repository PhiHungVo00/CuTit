import {
  configureGateway,
  GatewayRequestError,
  type KeyValue,
} from '@vietlearning/api-client';
import { getAuthSession } from '@vietlearning/api-client/session';
import type {
  AuthProvider,
  AuthRegisterResponse,
  AuthSignedIn,
} from '@vietlearning/contracts/api';
import { gatewayUrl } from '../networkUrls';
import { authStorage } from './storage';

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

const ERROR_BY_CODE: Record<string, string> = {
  invalid_credentials: 'Sai tên đăng nhập hoặc mật khẩu.',
  username_taken: 'Tên đăng nhập đã được sử dụng.',
  weak_password: 'Mật khẩu quá yếu, hãy chọn mật khẩu mạnh hơn.',
  rate_limited: 'Bạn thao tác quá nhanh, vui lòng thử lại sau.',
  quota_exceeded: 'Bạn đã hết lượt sử dụng hôm nay.',
  account_locked: 'Tài khoản đang bị khóa.',
  account_pending_deletion: 'Tài khoản đang chờ xóa.',
  account_deleted: 'Tài khoản đã bị xóa.',
  account_upgraded: 'Phiên khách đã được nâng cấp, hãy đăng nhập lại.',
  account_merged: 'Tài khoản đã được gộp ở thiết bị khác, hãy đăng nhập lại.',
  signed_out: 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.',
  invalid_token: 'Phiên đăng nhập không hợp lệ, hãy đăng nhập lại.',
  invalid_recovery_code: 'Mã khôi phục không đúng.',
  password_required: 'Tài khoản chưa có mật khẩu.',
  provider_unavailable: 'Tính năng đang tạm ngưng, vui lòng thử lại sau.',
};

/** Đổi lỗi bất kỳ (thường là GatewayRequestError) thành AuthError có thông báo tiếng Việt. */
export function authErrorMessage(err: unknown): string {
  return toAuthError(err).message;
}

function toAuthError(err: unknown): AuthError {
  if (err instanceof AuthError) return err;
  if (err instanceof GatewayRequestError) {
    const code = err.code;
    const byCode = code ? ERROR_BY_CODE[code] : undefined;
    if (byCode) return new AuthError(byCode, { code, status: err.status, kind: err.kind });
    const kind = err.kind;
    if (kind === 'offline') {
      return new AuthError('Không có kết nối mạng. Hãy kiểm tra rồi thử lại.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'timeout') {
      return new AuthError('Máy chủ phản hồi chậm, vui lòng thử lại.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'unauthorized') {
      return new AuthError('Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'quota') {
      return new AuthError('Bạn thao tác quá nhanh, vui lòng thử lại sau.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'invalid-request') {
      return new AuthError('Dữ liệu gửi lên chưa hợp lệ.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'contract') {
      return new AuthError('Phản hồi máy chủ không hợp lệ.', {
        code,
        status: err.status,
        kind,
      });
    }
    if (kind === 'unavailable') {
      return new AuthError('Máy chủ tạm thời không khả dụng, vui lòng thử lại sau.', {
        code,
        status: err.status,
        kind,
      });
    }
    return new AuthError('Có lỗi máy chủ, vui lòng thử lại.', {
      code,
      status: err.status,
      kind,
    });
  }
  if (
    err instanceof Error &&
    (err as { code?: string }).code === 'E_SECURE_STORAGE_RESET'
  ) {
    return new AuthError('Phiên lưu trên máy bị lỗi, hãy đăng nhập lại.', {
      code: 'E_SECURE_STORAGE_RESET',
    });
  }
  if (err instanceof Error && err.message) {
    return new AuthError('Có lỗi xảy ra, vui lòng thử lại.');
  }
  return new AuthError('Có lỗi xảy ra, vui lòng thử lại.');
}

/** Cấu hình Gateway + kho phiên; gọi lại được khi đổi mạng/môi trường. */
export function configureAuth(options?: { baseUrl?: string; storage?: KeyValue }): void {
  configureGateway({
    baseUrl: gatewayUrl(options?.baseUrl),
    storage: options?.storage ?? authStorage,
    getToken: () => session.getToken(),
    onUnauthorized: () => session.handleUnauthorized(),
    onAccountLocked: () => accountLockedListeners.forEach(listener => listener()),
  });
}

export const session = getAuthSession();
configureAuth();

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
