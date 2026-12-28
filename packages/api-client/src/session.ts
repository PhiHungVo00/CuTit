/**
 * Phiên người dùng phía client (import lười: `@vietlearning/api-client/session`).
 *
 * - Tài khoản khách được tạo LƯỜI ở lần gọi Gateway đầu tiên cần token (không bắt đăng ký).
 * - Dự án 3: khách có thể nâng cấp thành tài khoản thật (`kind: 'account'`) bằng Google hoặc tên đăng nhập/mật khẩu,
 *   hoặc đăng nhập tài khoản có sẵn (gộp tiến độ máy này qua `merge`). Nâng cấp xong, mã khôi phục bị XÓA khỏi máy.
 * - Access token chỉ giữ trong RAM; refresh token (+ mã khôi phục của khách) lưu bằng `gatewayStorage()`
 *   (Capacitor Preferences trên app, localStorage trên web) — không bao giờ có secret của server.
 * - Single-flight: nhiều request song song lúc khởi động chỉ tạo/làm mới MỘT lần.
 * - Khách, refresh thất bại (vd. mất phản hồi giữa lúc xoay vòng token): refresh → khôi phục bằng mã đã lưu → cuối
 *   cùng mới tạo khách mới.
 * - TÀI KHOẢN THẬT, refresh thất bại: KHÔNG tạo khách mới (sẽ rơi vào tài khoản trống), KHÔNG xóa dữ liệu trên máy;
 *   phát `signed-out` và từ chối mọi lần gọi sau (không gọi mạng) cho tới khi đăng nhập lại.
 * - Gateway báo `account_merged` (khách đã gộp/nâng cấp ở máy khác): phát `merged-elsewhere`, giữ dữ liệu, mời đăng nhập.
 * - Gateway báo `account_deleted` (tài khoản đã bị xóa ở máy khác): xóa phiên, phát `remote-deleted` và NÉM lỗi
 *   (không tạo khách mới trong cùng lần gọi — request đang chờ gửi lại sẽ không rơi vào tài khoản mới).
 *   App xóa dữ liệu trên máy; lần gọi sau mới tạo khách mới như người dùng mới.
 */
import { z, type ZodType } from 'zod';
import {
  AuthGuestResponseSchema,
  AuthNonceResponseSchema,
  AuthRegisterResponseSchema,
  AuthSignInResponseSchema,
  AuthSignedInSchema,
  AuthTokensSchema,
  BackupCodeResponseSchema,
  DeleteMeResultSchema,
  IdentityListResponseSchema,
  PasswordRecoveryOptionsResponseSchema,
  formatRecoveryCode,
  type AuthProvider,
  type AuthRegisterResponse,
  type AuthSignedIn,
  type AuthTokens
} from '@vietlearning/contracts/api';
import { GatewayRequestError, gatewayBaseUrl, gatewayStorage, type KeyValue } from './index.js';
import { gatewayConfig } from './config.js';

import { AUTH_STORAGE_KEY, localStorageKV } from './session/storage.js';
import type { AuthSession, SessionOptions, SignInResult, StoredAuth, UserChange, ConfirmedOwnerDeletion } from './session/types.js';

export { AUTH_STORAGE_KEY };
export type { AuthSession, SessionOptions, SignInResult, UserChange, UserChangeReason, ConfirmedOwnerDeletion, DeleteAccountResult } from './session/types.js';

/**
 * Năng lực đặt lại qua email đã cấu hình (không bảo đảm thư sẽ đến). Không cần phiên:
 * không tạo khách, không đọc/gửi token, cookie hay định danh. Gateway cũ, mạng lỗi hoặc
 * phản hồi không đúng contract ⇒ chỉ dùng mã dự phòng. Màn được phép hủy lúc rời đi.
 */
export async function fetchEmailResetAvailable(signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 4000);
  try {
    const res = await fetch(`${gatewayBaseUrl()}/v1/auth/recovery-options`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal
    });
    if (!res.ok || controller.signal.aborted) return false;
    const parsed = PasswordRecoveryOptionsResponseSchema.safeParse(await res.json());
    return !controller.signal.aborted && parsed.success && parsed.data.emailResetAvailable;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

let defaultGoogle: ((nonce: string) => Promise<string>) | undefined;
/** Host đăng ký một lần lúc khởi động (api-client không phụ thuộc native) */
export function setGoogleIdTokenProvider(fn: ((nonce: string) => Promise<string>) | undefined): void {
  defaultGoogle = fn;
}

/** Làm mới sớm 30 s trước hạn để request đang bay không gặp token vừa hết hạn */
const EARLY_MS = 30_000;
type SessionOwner = { userId: string; kind: 'account' | 'guest' };

function matchesOwner(stored: StoredAuth | null, owner: SessionOwner): boolean {
  return stored?.userId === owner.userId && (stored.kind ?? 'guest') === owner.kind;
}

export function createAuthSession(opts: SessionOptions = {}): AuthSession {
  const storage = () => opts.storage ?? gatewayStorage() ?? localStorageKV;
  const baseUrl = opts.baseUrl ?? gatewayBaseUrl;
  const now = opts.now ?? Date.now;
  const googleToken = () => opts.getGoogleIdToken ?? defaultGoogle;

  async function readError(res: Response): Promise<string | undefined> {
    try {
      return ((await res.json()) as { error?: string }).error;
    } catch {
      return undefined;
    }
  }

  async function googleNonce() {
    let res: Response;
    try {
      res = await fetch(`${baseUrl()}/v1/auth/nonce`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    } catch (err) {
      throw new GatewayRequestError('offline', err instanceof Error ? err.message : 'Lỗi mạng');
    }
    if (!res.ok) failCoded({ status: res.status, error: await readError(res) }, '/v1/auth/nonce');
    const nonce = AuthNonceResponseSchema.safeParse(await res.json());
    if (!nonce.success) throw new GatewayRequestError('contract', 'Phản hồi /v1/auth/nonce lệch contract');
    return nonce.data;
  }
  const listeners = new Set<(e: UserChange) => void>();
  const beforeEnd = new Set<() => Promise<void>>();
  const confirmedDeletionListeners = new Set<(deletion: ConfirmedOwnerDeletion) => Promise<void>>();
  // Credential still exists only during native exactly-owned cleanup; info/getToken
  // must never expose it as an active authenticated session during that window.
  let deletingOwner: SessionOwner | null = null;
  const runBeforeEnd = async (): Promise<void> => {
    if (beforeEnd.size === 0) return;
    const all = Promise.all([...beforeEnd].map((cb) => cb().catch(() => undefined)));
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([all, new Promise<void>((r) => (timer = setTimeout(r, 3000)))]);
    clearTimeout(timer);
  };
  let access: { token: string; userId: string; exp: number } | null = null;
  let inflight: Promise<string> | null = null;
  /** Thế hệ danh tính: tăng ở MỌI đường đổi/kết thúc phiên (đăng xuất, đăng nhập, gộp, khôi phục, xóa…); refresh/recover đến muộn của thế hệ cũ bị bỏ */
  let epoch = 0;
  const newEpoch = (): void => void epoch++;
  const staleErr = () => new GatewayRequestError('unauthorized', 'Phiên đã kết thúc', 401, 'signed_out');
  /** Sau signed-out / merged-elsewhere: không gọi mạng, không tạo khách cho tới khi đăng nhập lại */
  let blocked: { code: string; message: string } | null = null;

  const emit = (e: UserChange) => listeners.forEach((cb) => cb(e));
  const blockedError = () => new GatewayRequestError('unauthorized', blocked!.message, 401, blocked!.code);

  async function load(): Promise<StoredAuth | null> {
    const raw = await storage().get(AUTH_STORAGE_KEY);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as StoredAuth;
      return v && typeof v.refreshToken === 'string' && typeof v.userId === 'string' ? v : null;
    } catch {
      return null;
    }
  }
  const save = (v: StoredAuth) => storage().set(AUTH_STORAGE_KEY, JSON.stringify(v));

  /** POST tới /v1/*: lỗi mạng => 'offline' ngay (không treo các request phía sau) */
  async function post<S extends ZodType>(path: string, body: unknown, schema: S, bearer?: string): Promise<{ status: number; data?: z.infer<S>; error?: string }> {
    let res: Response;
    try {
      res = await fetch(`${baseUrl()}${path}`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
        body: JSON.stringify(body ?? {})
      });
    } catch (err) {
      throw new GatewayRequestError('offline', err instanceof Error ? err.message : 'Lỗi mạng');
    }
    if (!res.ok) return { status: res.status, error: await readError(res) };
    const parsed = schema.safeParse(res.status === 204 ? undefined : await res.json());
    if (!parsed.success) throw new GatewayRequestError('contract', `Phản hồi ${path} lệch contract`);
    return { status: res.status, data: parsed.data };
  }

  function fail(status: number, path: string): never {
    const kind = status === 429 ? 'quota' : status === 503 ? 'unavailable' : status === 401 ? 'unauthorized' : 'server';
    throw new GatewayRequestError(kind, `${path} trả ${status}`, status);
  }

  /** Lỗi có mã máy đọc được (username_taken, invalid_credentials, identity_in_use...) cho giao diện */
  function failCoded(r: { status: number; error?: string }, path: string): never {
    const kind = r.status === 429 ? 'quota' : r.status === 503 ? 'unavailable' : r.status === 401 || r.status === 403 ? 'unauthorized' : r.status >= 500 ? 'server' : 'invalid-request';
    throw new GatewayRequestError(kind, `${path} trả ${r.status}`, r.status, r.error);
  }

  function adopt(t: AuthTokens): string {
    access = { token: t.accessToken, userId: t.userId, exp: now() + t.expiresIn * 1000 };
    return t.accessToken;
  }

  /** Phiên không dùng được nhưng KHÔNG xóa gì trên máy; chặn tới khi đăng nhập lại */
  function endSession(reason: 'signed-out' | 'merged-elsewhere', code: string, message: string): never {
    newEpoch();
    access = null;
    blocked = { code, message };
    emit({ reason, userId: null });
    throw blockedError();
  }
  const mergedElsewhere = () => endSession('merged-elsewhere', 'account_merged', 'Tiến độ máy này đã gộp vào tài khoản ở máy khác. Hãy đăng nhập.');

  /** Lưu tài khoản thật: XÓA mã khôi phục khỏi máy (không còn cửa sau tự dùng) */
  async function adoptAccount(res: AuthSignedIn, reason: 'signed-in' | 'merged'): Promise<void> {
    newEpoch();
    blocked = null;
    await save({ userId: res.userId, refreshToken: res.refreshToken, recoveryCode: null, kind: 'account', providers: res.providers });
    adopt(res);
    emit({ reason, userId: res.userId });
    if (res.restorable) emit({ reason: 'pending-deletion', userId: res.userId });
  }

  /** Finalize ONLY an actual verified owner deletion. Retain other-owner credentials.
   * For RN hook failure, remove the revoked credential anyway, report local incomplete.
   * The durable host receipt, not a generic 401 or logout, authorizes any later cleanup.
   */
  async function finishDeleted(owner: SessionOwner, expectedEpoch: number, reason: ConfirmedOwnerDeletion['reason'], deleteAt: string | null): Promise<boolean> {
    const current = await load();
    if (epoch !== expectedEpoch || !matchesOwner(current, owner)) throw staleErr();
    newEpoch();
    const deletionEpoch = epoch;
    access = null;
    deletingOwner = owner;
    blocked = { code:'account_deleted', message:'Tài khoản đã được máy chủ xác nhận xóa' };
    let incomplete = false;
    // A synchronous event fences all existing owner callbacks before private
    // teardown, while info() hides the revoked owner despite the secure bytes.
    const hasCleanupHook=confirmedDeletionListeners.size>0;
    if (hasCleanupHook) {
      // One throwing subscriber must not leave another owner scope live.
      for(const listener of listeners){
        try{listener({reason:'deletion-confirmed',userId:null,deletedOwnerId:owner.userId});}
        catch{incomplete=true;}
      }
      for (const cb of confirmedDeletionListeners) {
        try { await cb({ ...owner, reason, deleteAt }); } catch { incomplete=true; }
      }
    }
    // A newer login must never be erased by an old deletion response/cleanup.
    let latest:StoredAuth|null;
    try{latest=await load();}catch{
      throw new GatewayRequestError('server','Không xác minh được phiên đã bị xóa',undefined,'account_deleted_local_cleanup');
    }
    if (epoch !== deletionEpoch || !matchesOwner(latest, owner)) {
      if (deletingOwner === owner) deletingOwner=null;
      throw staleErr();
    }
    try { await storage().remove(AUTH_STORAGE_KEY); } catch {
      // Keep logically revoked if secure removal itself failed, and surface failure.
      throw new GatewayRequestError('server','Không dọn được phiên đã bị xóa',undefined,'account_deleted_local_cleanup');
    }
    if (deletingOwner === owner) deletingOwner=null;
    if (epoch === deletionEpoch) {
      blocked=null;
      if(hasCleanupHook){
        for(const listener of listeners){
          try{listener({reason,userId:null,deletedOwnerId:owner.userId});}
          catch{incomplete=true;}
        }
      }else emit({reason,userId:null});
    }
    return incomplete;
  }

  /** Máy khác xóa: chỉ mã account_deleted đã xác nhận từ phiên hiện hành. */
  async function remoteDeleted(stored: StoredAuth, expectedEpoch: number): Promise<never> {
    const owner = { userId:stored.userId, kind:stored.kind??'guest' };
    const incomplete = await finishDeleted(owner,expectedEpoch,'remote-deleted',null);
    throw new GatewayRequestError('unauthorized', 'Tài khoản đã bị xóa trên thiết bị khác', 401, 'account_deleted',
      incomplete ? { localCleanupPending:true } : undefined);
  }

  async function createGuest(): Promise<string> {
    const e = epoch;
    const r = await post('/v1/auth/guest', {}, AuthGuestResponseSchema);
    if (!r.data) fail(r.status, '/v1/auth/guest');
    if (e !== epoch) throw staleErr(); // trong lúc chờ đã đăng nhập/đăng xuất: khách này không được ghi đè
    await save({ userId: r.data.userId, refreshToken: r.data.refreshToken, recoveryCode: r.data.recoveryCode, kind: 'guest' });
    emit({ reason: 'guest', userId: r.data.userId });
    return adopt(r.data);
  }

  async function obtain(owner?: SessionOwner): Promise<string> {
    if (blocked) throw blockedError();
    const e = epoch;
    const stored = await load();
    if (e !== epoch || (owner && !matchesOwner(stored, owner))) throw staleErr();
    if (!stored) return createGuest();
    const r = await post('/v1/auth/refresh', { refreshToken: stored.refreshToken }, AuthTokensSchema);
    if (stored.kind === 'account' || owner) {
      // Tab khác có thể đổi phiên trong lúc request đang bay mà không tăng epoch của tab này.
      const current = await load();
      if (current?.userId !== stored.userId || current.refreshToken !== stored.refreshToken) throw staleErr();
      if (r.data && r.data.userId !== stored.userId) throw staleErr();
    }
    if (e !== epoch) throw staleErr();
    if (r.data) {
      await save({ ...stored, refreshToken: r.data.refreshToken });
      if (e !== epoch) throw staleErr(); // đổi danh tính ngay lúc đang ghi: không đặt lại access của phiên cũ
      return adopt(r.data);
    }
    if (r.status !== 401) fail(r.status, '/v1/auth/refresh');
    if (r.error === 'account_deleted') return remoteDeleted(stored,e);
    if (r.error === 'account_merged' || r.error === 'account_upgraded') return mergedElsewhere();
    // Tài khoản thật: KHÔNG tự tạo khách (sẽ rơi vào tài khoản trống); báo đăng xuất, giữ dữ liệu trên máy
    if (stored.kind === 'account') return endSession('signed-out', 'signed_out', 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.');
    // Refresh token hỏng (vd. mất phản hồi lúc xoay vòng): cứu bằng mã khôi phục đã lưu
    if (stored.recoveryCode) {
      const rec = await post('/v1/auth/recover', { recoveryCode: stored.recoveryCode }, AuthTokensSchema);
      if (e !== epoch) throw staleErr();
      if (rec.data) {
        await save({ ...stored, userId: rec.data.userId, refreshToken: rec.data.refreshToken });
        if (e !== epoch) throw staleErr();
        return adopt(rec.data);
      }
      if (rec.status !== 401) fail(rec.status, '/v1/auth/recover');
      if (rec.error === 'account_deleted') return remoteDeleted(stored,e);
      if (rec.error === 'account_merged' || rec.error === 'account_upgraded') return mergedElsewhere();
    }
    // Tài khoản không còn (đã xóa ở máy khác): bắt đầu tài khoản khách mới
    await storage().remove(AUTH_STORAGE_KEY);
    return createGuest();
  }

  /**
   * Refresh token xoay vòng một lần dùng: hai tab cùng đổi một token thì Gateway coi là bị lộ và thu hồi CẢ HỌ
   * (đăng xuất cả hai). Khóa theo origin để tab chờ nhau, tab sau đọc lại token mới đã lưu.
   */
  function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
    const locks = opts.locks === undefined ? (globalThis as { navigator?: { locks?: NonNullable<SessionOptions['locks']> } }).navigator?.locks : opts.locks;
    return locks ? locks.request('becutit.auth.refresh', task) : task();
  }

  function ensure(owner?: SessionOwner): Promise<string> {
    inflight ??= withRefreshLock(() => obtain(owner)).finally(() => {
      inflight = null;
    });
    return inflight;
  }

  async function getToken(): Promise<string | null> {
    if (blocked) throw blockedError();
    if (access && access.exp - EARLY_MS > now()) {
      const e = epoch;
      // Kho web dùng chung giữa các tab, còn access token chỉ có trong RAM của từng tab.
      const stored = await load().catch(() => null);
      if (e !== epoch) throw staleErr();
      if (stored && access?.userId !== stored.userId) {
        if (stored.kind === 'account') return getAccountToken(stored.userId);
        access = null;
      }
      if (access && access.exp - EARLY_MS > now()) return access.token;
    }
    return ensure();
  }

  async function getAccountToken(userId: string, rejectedToken?: string): Promise<string> {
    return getUserToken({ userId, kind: 'account' }, rejectedToken);
  }

  async function getUserToken(owner: SessionOwner, rejectedToken?: string): Promise<string> {
    const e = epoch;
    const confirmAccount = async () => {
      const current = await load();
      if (e !== epoch || !matchesOwner(current, owner)) throw staleErr();
      if (blocked) throw blockedError();
    };
    await confirmAccount();
    if (access?.userId === owner.userId) {
      if (access.token === rejectedToken) access = null;
      else if (access.exp - EARLY_MS > now()) return access.token;
    }
    await ensure(owner);
    await confirmAccount();
    if (access?.userId !== owner.userId || access.token === rejectedToken) throw staleErr();
    return access.token;
  }

  /** Bearer của khách đang có trên máy; không có phiên/đã là tài khoản => undefined (không tạo khách chỉ để đăng ký) */
  async function guestBearer(): Promise<string | undefined> {
    const st = await load();
    // Đã chặn (merged-elsewhere / signed-out): đăng nhập lại không kèm Bearer — đây là lối ra duy nhất của trạng thái chặn
    if (!st || st.kind === 'account' || blocked) return undefined;
    try {
      return (await getToken()) ?? undefined;
    } catch (err) {
      if (blocked) return undefined; // vừa phát hiện account_merged (vd. mở lại app): đăng nhập như máy chưa có phiên
      throw err;
    }
  }

  /** fetch có Bearer, gửi lại MỘT lần khi 401 (access token hết hạn). Lỗi HTTP => ném GatewayRequestError. */
  async function authedFetch(method: 'GET' | 'POST' | 'DELETE', path: string, body: unknown): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const token = await getToken();
      let res: Response;
      try {
        res = await fetch(`${baseUrl()}${path}`, {
          method,
          headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {})
        });
      } catch (err) {
        throw new GatewayRequestError('offline', err instanceof Error ? err.message : 'Lỗi mạng');
      }
      if (res.ok) return res;
      let error: string | undefined;
      try {
        error = ((await res.json()) as { error?: string }).error;
      } catch {
        /* không phải JSON */
      }
      if (res.status === 401 && attempt === 0 && error !== 'invalid_credentials') {
        access = null;
        continue;
      }
      if (error === 'account_locked') gatewayConfig().onAccountLocked?.();
      failCoded({ status: res.status, error }, path);
    }
  }

  /**
   * Gọi /v1/me/* và kiểm thân trả về theo contract.
   * 401 `invalid_credentials` (sai mật khẩu hiện tại) KHÔNG gửi lại: gửi lại là tự đốt thêm một lần thử sai.
   */
  async function authed<S extends ZodType>(method: 'GET' | 'POST' | 'DELETE', path: string, body: unknown, schema: S): Promise<z.infer<S>> {
    const res = await authedFetch(method, path, body);
    const parsed = schema.safeParse(res.status === 204 ? undefined : await res.json());
    if (!parsed.success) throw new GatewayRequestError('contract', `Phản hồi ${path} lệch contract`);
    return parsed.data;
  }

  return {
    getToken,
    getAccountToken,
    getUserToken,

    async handleUnauthorized() {
      access = null;
      try {
        return Boolean(await ensure());
      } catch (err) {
        // để request() ném đúng mã account_deleted (không nuốt thành 401 chung)
        if (err instanceof GatewayRequestError && err.code === 'account_deleted') throw err;
        return false;
      }
    },

    async info() {
      const s = await load();
      return s && !(deletingOwner && matchesOwner(s,deletingOwner)) ? { userId: s.userId, recoveryCode: s.recoveryCode, kind: s.kind ?? 'guest', providers: s.providers ?? [] } : null;
    },

    async hasStoredOwner(ownerId) {
      const raw=await storage().get(AUTH_STORAGE_KEY);
      if(raw===null)return false;
      let stored:unknown;
      try{stored=JSON.parse(raw);}catch{throw new GatewayRequestError('contract','Phiên lưu chưa xác minh được');}
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if(!stored||typeof stored!=='object'||Array.isArray(stored)||
        typeof (stored as StoredAuth).userId!=='string'||!uuid.test((stored as StoredAuth).userId)||
        typeof (stored as StoredAuth).refreshToken!=='string'||!(stored as StoredAuth).refreshToken)
        throw new GatewayRequestError('contract','Phiên lưu chưa xác minh được');
      return (stored as StoredAuth).userId===ownerId;
    },

    async recover(code) {
      const r = await post('/v1/auth/recover', { recoveryCode: code }, AuthTokensSchema);
      if (!r.data) {
        if (r.status === 400 || r.status === 401) throw new GatewayRequestError('unauthorized', 'Mã khôi phục không đúng', r.status, r.error === 'account_upgraded' ? 'account_upgraded' : 'invalid_recovery_code');
        fail(r.status, '/v1/auth/recover');
      }
      newEpoch();
      blocked = null;
      await save({ userId: r.data.userId, refreshToken: r.data.refreshToken, recoveryCode: formatRecoveryCode(code), kind: 'guest' });
      adopt(r.data);
      emit({ reason: 'recovered', userId: r.data.userId });
      return r.data.userId;
    },

    async deleteAccount(mode, expectedOwner) {
      const e = epoch;
      const stored = await load();
      if (!stored) {
        if (expectedOwner || epoch !== e) throw staleErr();
        // Chưa từng có phiên: không gửi request hoặc cleanup bất kỳ owner nào.
        emit({ reason:'deleted',userId:null });
        return { deleteAt:null };
      }
      const owner = { userId:stored.userId, kind:stored.kind??'guest' };
      if (epoch!==e || expectedOwner && !matchesOwner(stored,expectedOwner)) throw staleErr();
      await runBeforeEnd();
      const selected=await load();
      if (epoch!==e || !matchesOwner(selected,owner)) throw staleErr();
      const token = await getUserToken(owner);
      const beforeSend=await load();
      if(epoch!==e || !matchesOwner(beforeSend,owner))throw staleErr();
      let res:Response;
      try {
        res = await fetch(`${baseUrl()}/v1/me`, {
          method:'DELETE',
          headers:{ Accept:'application/json',Authorization:`Bearer ${token}`,...(mode?{'Content-Type':'application/json'}:{}) },
          ...(mode?{body:JSON.stringify({mode})}:{}),
        });
      }catch{
        throw new GatewayRequestError('offline','Lỗi mạng');
      }
      // An arbitrary 401 is NOT proof of deletion. Only explicit account_deleted
      // or a genuine contract-valid success authorizes cleanup.
      let deleteAt:string|null=null;
      if(!res.ok){
        const error=await readError(res);
        if(res.status!==401||error!=='account_deleted')failCoded({status:res.status,error},'/v1/me');
      }else{
        const raw:unknown=await res.json().catch(()=>undefined);
        const parsed=DeleteMeResultSchema.safeParse(raw);
        const old=raw&&typeof raw==='object'&&!Array.isArray(raw)&&(raw as {deleted?:unknown}).deleted===true;
        if(parsed.success)deleteAt=parsed.data.deleteAt;
        else if(!old)throw new GatewayRequestError('contract','DELETE /v1/me lệch contract');
      }
      const incomplete=await finishDeleted(owner,e,'deleted',deleteAt);
      return incomplete?{deleteAt,localCleanupPending:true}:{deleteAt};
    },

    async register(username, password) {
      const bearer = await guestBearer();
      const r = await post('/v1/auth/register', { username, password }, AuthRegisterResponseSchema, bearer);
      if (!r.data) failCoded(r, '/v1/auth/register');
      await adoptAccount(r.data, 'signed-in');
      return r.data;
    },

    async login(username, password) {
      const r = await post('/v1/auth/login', { username, password }, AuthSignedInSchema);
      if (!r.data) failCoded(r, '/v1/auth/login');
      await adoptAccount(r.data, 'signed-in');
      return r.data;
    },

    async signInWithGoogle() {
      const getIdToken = googleToken();
      if (!getIdToken) throw new GatewayRequestError('unavailable', 'Đăng nhập Google chưa được cấu hình', undefined, 'google_not_configured');
      const { nonce } = await googleNonce();
      let credential: { idToken: string; nonce: string };
      try {
        credential = { idToken: await getIdToken(nonce), nonce };
      } catch (err) {
        const code = (err as { code?: string } | null)?.code;
        const mapped = code === 'cancelled' ? 'google_cancelled' : code === 'no_account' ? 'google_no_account' : code === 'popup_blocked' ? 'google_popup_blocked' : 'google_failed';
        throw new GatewayRequestError('invalid-request', err instanceof Error ? err.message : 'Lỗi đăng nhập Google', undefined, mapped);
      }
      const bearer = await guestBearer();
      const r = await post(bearer ? '/v1/me/identities/google' : '/v1/auth/google', credential, AuthSignInResponseSchema, bearer);
      if (!r.data) failCoded(r, bearer ? '/v1/me/identities/google' : '/v1/auth/google');
      if (r.data.status === 'needs_merge') return r.data;
      await adoptAccount(r.data, 'signed-in');
      return r.data;
    },

    async merge(mergeTicket, strategy) {
      const bearer = await guestBearer();
      const r = await post('/v1/me/merge', { mergeTicket, strategy }, AuthSignedInSchema, bearer);
      if (!r.data) failCoded(r, '/v1/me/merge');
      await adoptAccount(r.data, 'merged');
      return r.data;
    },

    async restore() {
      // Gateway chỉ bỏ hạn xóa ({ deleteAt: null }); token đã cấp lúc đăng nhập vẫn dùng tiếp
      await authed('POST', '/v1/me/restore', {}, DeleteMeResultSchema);
    },

    async forgotPassword(usernameOrEmail) {
      const r = await post('/v1/auth/password/forgot', { usernameOrEmail }, z.object({}).passthrough());
      if (!r.data) failCoded(r, '/v1/auth/password/forgot');
    },

    async resetPasswordWithEmail(usernameOrEmail, code, newPassword) {
      const r = await post('/v1/auth/password/reset-email', { usernameOrEmail, code, newPassword }, z.undefined());
      if (r.status >= 300) failCoded(r, '/v1/auth/password/reset-email');
    },

    async resetPasswordWithBackup(username, backupCode, newPassword) {
      const r = await post('/v1/auth/password/reset-backup', { username, backupCode, newPassword }, BackupCodeResponseSchema);
      if (!r.data) failCoded(r, '/v1/auth/password/reset-backup');
      return r.data;
    },

    async changePassword(currentPassword, newPassword) {
      const t = await authed('POST', '/v1/me/password', { currentPassword, newPassword }, AuthTokensSchema);
      // Mọi refresh token cũ đã bị thu hồi: lưu token mới, nếu không máy này bị đăng xuất ở lần làm mới kế tiếp
      const st = await load();
      if (st) await save({ ...st, refreshToken: t.refreshToken });
      adopt(t);
      emit({ reason: 'password-changed', userId: t.userId });
    },

    async startEmailLink(email, currentPassword) {
      await authed('POST', '/v1/me/email/start', { email, currentPassword }, z.object({}).passthrough());
    },

    async verifyEmailLink(email, code) {
      return (await authed('POST', '/v1/me/email/verify', { email, code }, IdentityListResponseSchema)).identities;
    },

    async rotateBackupCode(currentPassword) {
      return authed('POST', '/v1/me/backup-code', { currentPassword }, BackupCodeResponseSchema);
    },

    async removeIdentity(id) {
      return (await authed('DELETE', `/v1/me/identities/${encodeURIComponent(id)}`, undefined, IdentityListResponseSchema)).identities;
    },

    blockedReason() {
      return blocked ? (blocked.code === 'account_merged' ? 'merged_elsewhere' : 'signed_out') : null;
    },

    async logout(everywhere) {
      let st = await load();
      if (st) {
        await runBeforeEnd();
        // Móc trước đăng xuất có thể gọi API có xác thực ⇒ refresh token đã xoay vòng: đọc lại để thu hồi đúng token còn hiệu lực
        // Một lần xoay vòng còn dở nên xong trước khi đọc lại, nhưng chờ có trần (mạng treo không được chặn đăng xuất)
        if (inflight) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([inflight.catch(() => undefined), new Promise<void>((r) => (timer = setTimeout(r, 3000)))]);
          clearTimeout(timer);
        }
        st = (await load()) ?? st;
        let res: Response;
        try {
          res = await fetch(`${baseUrl()}/v1/auth/logout`, {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: st.refreshToken, ...(everywhere ? { everywhere: true } : {}) })
          });
        } catch (err) {
          throw new GatewayRequestError('offline', err instanceof Error ? err.message : 'Lỗi mạng');
        }
        if (!res.ok) failCoded({ status: res.status }, '/v1/auth/logout');
      }
      newEpoch();
      access = null;
      blocked = null;
      await storage().remove(AUTH_STORAGE_KEY);
      emit({ reason: 'signed-out', userId: null });
    },

    async exportData() {
      // Trả NGUYÊN VĂN tệp máy chủ gửi: không parse để tệp tải về không mất trường nào
      return (await authedFetch('GET', '/v1/me/export', undefined)).text();
    },

    async identities() {
      return (await authed('GET', '/v1/me/identities', undefined, IdentityListResponseSchema)).identities;
    },

    onUserChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },

    onConfirmedOwnerDeletion(cb) {
      confirmedDeletionListeners.add(cb);
      return () => confirmedDeletionListeners.delete(cb);
    },

    onBeforeEnd(cb) {
      beforeEnd.add(cb);
      return () => beforeEnd.delete(cb);
    }
  };
}

let singleton: AuthSession | null = null;

/** Một phiên dùng chung cho cả app (Host gắn vào getToken; M12 dùng để khôi phục/xóa tài khoản) */
export function getAuthSession(): AuthSession {
  return (singleton ??= createAuthSession());
}

/** chỉ dùng cho test */
export function resetAuthSessionForTest(): void {
  singleton = null;
}
