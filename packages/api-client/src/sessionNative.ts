/**
 * Phiên người dùng dành cho app React Native (`@vietlearning/api-client/session-native`).
 *
 * Tách khỏi `@vietlearning/api-client/session` để gói web không gánh mã dọn dữ liệu native
 * (móc xác nhận xóa từ máy chủ, che phiên đang xóa, kiểm tra owner thô trong kho bảo mật).
 */
import { DeleteMeResultSchema } from '@vietlearning/contracts/api';
import { GatewayRequestError, type KeyValue } from './index.js';
import { AUTH_STORAGE_KEY } from './session/storage.js';
import type {
  AuthSession,
  SessionOptions,
  SignInResult,
  StoredAuth,
  UserChange,
  UserChangeReason
} from './session/types.js';
import {
  createAuthSessionCore,
  matchesOwner,
  resetAuthSessionForTest,
  setGoogleIdTokenProvider,
  type SessionOwner
} from './session/core.js';
import { setAuthSession } from './session/singleton.js';

export { AUTH_STORAGE_KEY, setGoogleIdTokenProvider };
export type { SessionOptions, SignInResult, UserChange, UserChangeReason };

export type NativeUserChangeReason =
  | UserChangeReason
  /** Local owner scopes revoke before confirmed cleanup; only used when host registers deletion hook. */
  | 'deletion-confirmed';

export interface NativeUserChange {
  reason: NativeUserChangeReason;
  /** null khi tài khoản vừa bị xóa / đăng xuất */
  userId: string | null;
  /** Exact owner confirmed deleted; provided when host registered cleanup hook. */
  deletedOwnerId?: string;
}

export type ConfirmedOwnerDeletion = {
  userId: string;
  kind: 'guest' | 'account';
  reason: 'deleted' | 'remote-deleted';
  deleteAt: string | null;
};

export type DeleteAccountResult = { deleteAt: string | null; localCleanupPending?: true };

export interface NativeAuthSession extends Omit<AuthSession, 'deleteAccount' | 'onUserChange'> {
  /** Metadata-only exact stored owner check for a durably confirmed deletion.
   * Does not return credentials or create/refresh a session; malformed state is not absence.
   */
  hasStoredOwner(ownerId: string): Promise<boolean>;
  /**
   * Xóa tài khoản trên server rồi xóa phiên trên máy. mode 'grace' = khóa ngay, xóa hẳn sau 30 ngày (khôi phục được);
   * 'now' (mặc định, như trước dự án 3) = xóa hẳn ngay. Trả hạn xóa (grace) hoặc null.
   */
  deleteAccount(mode?: 'grace' | 'now', expectedOwner?: SessionOwner): Promise<DeleteAccountResult>;
  /** Only after an actual same-owner acknowledged deletion, before local credential removal.
   * Failure never restores the revoked session; host must preserve unresolved data/marker.
   * Not called for ordinary logout, expired sessions, unknown errors or wrong owners.
   */
  onConfirmedOwnerDeletion(cb: (deletion: ConfirmedOwnerDeletion) => Promise<void>): () => void;
  onUserChange(cb: (e: NativeUserChange) => void): () => void;
}

interface NativeSessionControl {
  storage: () => KeyValue;
  baseUrl: () => string;
  epoch: () => number;
  newEpoch: () => void;
  clearAccess: () => void;
  setBlocked: (b: { code: string; message: string } | null) => void;
  staleErr: () => GatewayRequestError;
  load: () => Promise<StoredAuth | null>;
  readError: (res: Response) => Promise<string | undefined>;
  failCoded: (r: { status: number; error?: string }, path: string) => never;
  runBeforeEnd: () => Promise<void>;
  getUserToken: (owner: SessionOwner) => Promise<string>;
  listeners: Set<(e: UserChange) => void>;
  emit: (e: UserChange) => void;
}

export function createNativeAuthSession(opts: SessionOptions = {}): NativeAuthSession {
  const confirmedDeletionListeners = new Set<(deletion: ConfirmedOwnerDeletion) => Promise<void>>();
  // Credential still exists only during native exactly-owned cleanup; info/getToken
  // must never expose it as an active authenticated session during that window.
  let deletingOwner: SessionOwner | null = null;
  let ctrl!: NativeSessionControl;

  /** Finalize ONLY an actual verified owner deletion. Retain other-owner credentials.
   * For RN hook failure, remove the revoked credential anyway, report local incomplete.
   * The durable host receipt, not a generic 401 or logout, authorizes any later cleanup.
   */
  async function finishDeleted(
    owner: SessionOwner,
    expectedEpoch: number,
    reason: ConfirmedOwnerDeletion['reason'],
    deleteAt: string | null
  ): Promise<boolean> {
    const current = await ctrl.load();
    if (ctrl.epoch() !== expectedEpoch || !matchesOwner(current, owner)) throw ctrl.staleErr();
    ctrl.newEpoch();
    const deletionEpoch = ctrl.epoch();
    ctrl.clearAccess();
    deletingOwner = owner;
    ctrl.setBlocked({ code: 'account_deleted', message: 'Tài khoản đã được máy chủ xác nhận xóa' });
    let incomplete = false;
    // A synchronous event fences all existing owner callbacks before private
    // teardown, while info() hides the revoked owner despite the secure bytes.
    const hasCleanupHook = confirmedDeletionListeners.size > 0;
    const listeners = ctrl.listeners as unknown as Set<(e: NativeUserChange) => void>;
    if (hasCleanupHook) {
      // One throwing subscriber must not leave another owner scope live.
      for (const listener of listeners) {
        try {
          listener({ reason: 'deletion-confirmed', userId: null, deletedOwnerId: owner.userId });
        } catch {
          incomplete = true;
        }
      }
      for (const cb of confirmedDeletionListeners) {
        try {
          await cb({ ...owner, reason, deleteAt });
        } catch {
          incomplete = true;
        }
      }
    }
    // A newer login must never be erased by an old deletion response/cleanup.
    let latest: StoredAuth | null;
    try {
      latest = await ctrl.load();
    } catch {
      throw new GatewayRequestError('server', 'Không xác minh được phiên đã bị xóa', undefined, 'account_deleted_local_cleanup');
    }
    if (ctrl.epoch() !== deletionEpoch || !matchesOwner(latest, owner)) {
      if (deletingOwner === owner) deletingOwner = null;
      throw ctrl.staleErr();
    }
    try {
      await ctrl.storage().remove(AUTH_STORAGE_KEY);
    } catch {
      // Keep logically revoked if secure removal itself failed, and surface failure.
      throw new GatewayRequestError('server', 'Không dọn được phiên đã bị xóa', undefined, 'account_deleted_local_cleanup');
    }
    if (deletingOwner === owner) deletingOwner = null;
    if (ctrl.epoch() === deletionEpoch) {
      ctrl.setBlocked(null);
      if (hasCleanupHook) {
        for (const listener of listeners) {
          try {
            listener({ reason, userId: null, deletedOwnerId: owner.userId });
          } catch {
            incomplete = true;
          }
        }
      } else {
        ctrl.emit({ reason, userId: null });
      }
    }
    return incomplete;
  }

  /** Máy khác xóa: chỉ mã account_deleted đã xác nhận từ phiên hiện hành. */
  async function remoteDeleted(stored: StoredAuth, expectedEpoch: number): Promise<never> {
    const owner: SessionOwner = { userId: stored.userId, kind: stored.kind ?? 'guest' };
    const incomplete = await finishDeleted(owner, expectedEpoch, 'remote-deleted', null);
    throw new GatewayRequestError(
      'unauthorized',
      'Tài khoản đã bị xóa trên thiết bị khác',
      401,
      'account_deleted',
      incomplete ? { localCleanupPending: true } : undefined
    );
  }

  const base = createAuthSessionCore(
    opts,
    (storage, baseUrl, epoch, newEpoch, clearAccess, setBlocked, staleErr, load, readError, failCoded, runBeforeEnd, getUserToken, listeners, emit) => {
      ctrl = { storage, baseUrl, epoch, newEpoch, clearAccess, setBlocked, staleErr, load, readError, failCoded, runBeforeEnd, getUserToken, listeners, emit };
      return remoteDeleted;
    }
  );

  return {
    ...base,

    async info() {
      const s = await ctrl.load();
      return s && !(deletingOwner && matchesOwner(s, deletingOwner))
        ? { userId: s.userId, recoveryCode: s.recoveryCode, kind: s.kind ?? 'guest', providers: s.providers ?? [] }
        : null;
    },

    async hasStoredOwner(ownerId) {
      const raw = await ctrl.storage().get(AUTH_STORAGE_KEY);
      if (raw === null) return false;
      let stored: unknown;
      try {
        stored = JSON.parse(raw);
      } catch {
        throw new GatewayRequestError('contract', 'Phiên lưu chưa xác minh được');
      }
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (
        !stored ||
        typeof stored !== 'object' ||
        Array.isArray(stored) ||
        typeof (stored as StoredAuth).userId !== 'string' ||
        !uuid.test((stored as StoredAuth).userId) ||
        typeof (stored as StoredAuth).refreshToken !== 'string' ||
        !(stored as StoredAuth).refreshToken
      ) {
        throw new GatewayRequestError('contract', 'Phiên lưu chưa xác minh được');
      }
      return (stored as StoredAuth).userId === ownerId;
    },

    async deleteAccount(mode, expectedOwner) {
      const e = ctrl.epoch();
      const stored = await ctrl.load();
      if (!stored) {
        if (expectedOwner || ctrl.epoch() !== e) throw ctrl.staleErr();
        // Chưa từng có phiên: không gửi request hoặc cleanup bất kỳ owner nào.
        ctrl.emit({ reason: 'deleted', userId: null });
        return { deleteAt: null };
      }
      const owner: SessionOwner = { userId: stored.userId, kind: stored.kind ?? 'guest' };
      if (ctrl.epoch() !== e || (expectedOwner && !matchesOwner(stored, expectedOwner))) throw ctrl.staleErr();
      await ctrl.runBeforeEnd();
      const selected = await ctrl.load();
      if (ctrl.epoch() !== e || !matchesOwner(selected, owner)) throw ctrl.staleErr();
      const token = await ctrl.getUserToken(owner);
      const beforeSend = await ctrl.load();
      if (ctrl.epoch() !== e || !matchesOwner(beforeSend, owner)) throw ctrl.staleErr();
      let res: Response;
      try {
        res = await fetch(`${ctrl.baseUrl()}/v1/me`, {
          method: 'DELETE',
          headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(mode ? { 'Content-Type': 'application/json' } : {}) },
          ...(mode ? { body: JSON.stringify({ mode }) } : {})
        });
      } catch {
        throw new GatewayRequestError('offline', 'Lỗi mạng');
      }
      // An arbitrary 401 is NOT proof of deletion. Only explicit account_deleted
      // or a genuine contract-valid success authorizes cleanup.
      let deleteAt: string | null = null;
      if (!res.ok) {
        const error = await ctrl.readError(res);
        if (res.status !== 401 || error !== 'account_deleted') ctrl.failCoded({ status: res.status, error }, '/v1/me');
      } else {
        const raw: unknown = await res.json().catch(() => undefined);
        const parsed = DeleteMeResultSchema.safeParse(raw);
        const old = raw && typeof raw === 'object' && !Array.isArray(raw) && (raw as { deleted?: unknown }).deleted === true;
        if (parsed.success) deleteAt = parsed.data.deleteAt;
        else if (!old) throw new GatewayRequestError('contract', 'DELETE /v1/me lệch contract');
      }
      const incomplete = await finishDeleted(owner, e, 'deleted', deleteAt);
      return incomplete ? { deleteAt, localCleanupPending: true } : { deleteAt };
    },

    onConfirmedOwnerDeletion(cb) {
      confirmedDeletionListeners.add(cb);
      return () => confirmedDeletionListeners.delete(cb);
    },

    onUserChange(cb) {
      return base.onUserChange(cb as (e: UserChange) => void);
    }
  };
}

let nativeSingleton: NativeAuthSession | null = null;

/** Phiên đơn dùng chung cho app React Native; đồng bộ vào singleton của `session.ts` để diligence/verifiedXp/feedback cùng phiên. */
export function getNativeAuthSession(): NativeAuthSession {
  if (!nativeSingleton) {
    nativeSingleton = createNativeAuthSession();
    setAuthSession(nativeSingleton as unknown as AuthSession);
  }
  return nativeSingleton;
}

/** chỉ dùng cho test */
export function resetNativeAuthSessionForTest(): void {
  nativeSingleton = null;
  resetAuthSessionForTest();
}
