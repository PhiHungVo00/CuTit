/** Kiểu của đồng bộ (nội bộ `sync/`; tên công khai được xuất lại từ `../sync.ts`). */
import type { SyncEvent, SyncResponse } from '@vietlearning/contracts/api';
import type { Preferences, Profile } from '../index.js';

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Sự kiện do tính năng khác (GĐ1: xp.add, lesson.progress, achievement.earn) đưa vào hàng đợi */
export type NewSyncEvent = DistributiveOmit<SyncEvent, 'clientEventId' | 'at'> & { at?: string };

export interface Shadow {
  profile: Profile;
  preferences: Preferences;
  srs: Record<string, string>; // itemRef -> JSON thẻ
  activity: Record<string, number>;
  consents: string[];
  /** `at` của lượt làm bài mới nhất đã đưa vào hàng đợi */
  attemptCursor: string | null;
}

/** Bóng của tiến độ lộ trình (đã đưa vào hàng đợi) */
export interface ProgressShadow {
  xpByDay: Record<string, number>;
  /** lessonId -> điểm 0–100 đã gửi (so theo đơn vị server để không gửi lại mãi vì làm tròn) */
  lessons: Record<string, number>;
  testedOut: string[];
  frozenDays: string[];
  goalDays: string[];
  /** JSON [lessonsDone, freezes, dailyGoal] */
  scalars: string;
  /** GĐ4: khóa huy hiệu đã gửi (thiếu ở bản ghi cũ => coi như rỗng) */
  badges?: string[];
}

export interface Persisted {
  cameraConsentVersion?: string;
  /** userId của tài khoản mà bóng/hàng đợi thuộc về (null = chưa biết) */
  owner: string | null;
  outbox: SyncEvent[];
  shadow: Shadow;
  /** thiếu ở bản ghi trước khi có đồng bộ tiến độ => coi như mặc định (tải lên tiến độ cũ) */
  progressShadow?: ProgressShadow;
  lastSyncAt: string | null;
  /**
   * Đã chuyển sang tài khoản khôi phục nhưng CHƯA kéo được dữ liệu của nó (mất mạng / app bị tắt giữa chừng).
   * Còn cờ này: không đưa dữ liệu máy cũ vào hàng đợi; lần gửi kế tiếp chỉ kéo và THAY dữ liệu.
   */
  replacePending?: boolean;
  /**
   * Dự án 3 Task 5 — đang gộp khách này (= owner lúc bắt đầu) vào tài khoản: đặt TRƯỚC khi gọi POST /v1/me/merge.
   * Server đã gộp nhưng phản hồi mất (mạng rớt) => lần sau phiên đổi sang tài khoản đích, engine NHẬN chủ mới và giữ bóng
   * (không tải lại toàn bộ dữ liệu máy dưới id sự kiện mới => không cộng XP hai lần).
   */
  mergeFrom?: string | null;
  /** Vừa đăng nhập: hỏi server phiên này là của ai TRƯỚC khi gửi hàng đợi cũ (xem `flush({ newOwner })`) */
  verifyOwner?: boolean;
  /** Đăng xuất đang chờ mạng (sống qua lần mở lại app; Host gọi lại `signOut(logout)` khi thấy cờ này trong status) */
  signOutPending?: boolean;
}

export interface SyncStatus {
  pending: number;
  lastSyncAt: string | null;
  syncing: boolean;
  /** lỗi lần gửi gần nhất (vd. 'offline'); null = ổn */
  error: string | null;
  /** đăng xuất đang chờ mạng (hiện "Sẽ đăng xuất khi có mạng" + nút Hủy); về false khi xong hoặc khi hủy */
  signOutPending: boolean;
}

export type SignOutResult = 'done' | 'waiting-network' | 'cancelled';

export interface SyncTransport {
  push(events: SyncEvent[]): Promise<SyncResponse>;
}

export interface SyncStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SyncOptions {
  transport: SyncTransport;
  /** có tài khoản trên máy chưa — chưa có thì không “kéo” lúc khởi động (tài khoản khách tạo lười) */
  hasAccount?: () => Promise<boolean>;
  storage?: SyncStorage;
  debounceMs?: number;
  now?: () => Date;
  /** gọi sau khi resetLocal xóa dữ liệu trên máy (Host: hủy lịch nhắc học) */
  onLocalReset?: () => void;
}

export interface SyncEngine {
  /**
   * Gửi hàng đợi (và kéo ảnh chụp nếu `pull`); true = đã đồng bộ hết.
   * `newOwner`: vừa đăng nhập, phiên có thể đã sang tài khoản khác. Hỏi server trước; đúng là chủ mới thì tải dữ liệu máy
   * lên một lần (bỏ hàng đợi của khách, vì dữ liệu đó đã nằm trong kho học) và giữ số bài đã học lớn hơn.
   */
  flush(opts?: { pull?: boolean; newOwner?: boolean }): Promise<boolean>;
  /**
   * Đổi sang tài khoản khác trên máy này (khôi phục bằng mã): tạm dừng gửi, chạy `switchAccount`
   * (vd. session.recover), rồi bỏ hàng đợi cũ và THAY dữ liệu máy bằng dữ liệu server.
   * `switchAccount` lỗi (mã sai, mất mạng) => giữ nguyên dữ liệu + hàng đợi.
   */
  pullAndReplace(switchAccount?: () => Promise<unknown>): Promise<void>;
  /**
   * Xóa tài khoản: tạm dừng gửi, chạy `deleteAccount` (DELETE /v1/me) rồi xóa dữ liệu học trên máy,
   * hàng đợi và bóng (không đẩy lại dữ liệu đã xóa). `deleteAccount` lỗi => giữ nguyên mọi thứ.
   */
  resetLocal(deleteAccount?: () => Promise<unknown>): Promise<void>;
  /**
   * Dự án 3 Task 5 — gộp khách trên máy này vào tài khoản (đề xuất A6.2(3)):
   * 1. đẩy HẾT hàng đợi lên khách (bắt buộc có mạng; lỗi => ném lỗi, hàng đợi và dữ liệu giữ nguyên, chưa gọi merge);
   * 2. `switchAccount()` = POST /v1/me/merge + lưu token đích, trả `{userId}` của đích;
   * 3. đổi chủ hàng đợi sang đích (KHÔNG xóa hàng đợi, KHÔNG tải lại dữ liệu máy);
   * 4. kéo ảnh chụp đã gộp từ server (gộp vào máy, không thay hẳn: dữ liệu chỉ có trên máy như lỗi gần đây được giữ).
   * `guestGone: true` (máy thứ ba nhận `merged-elsewhere`, hoặc phản hồi gộp bị mất): bỏ bước 1 — khách không còn —
   * hàng đợi cũ được gửi vào đích với nguyên `clientEventId` (server đã chép sổ chống trùng => không cộng hai lần).
   */
  mergeInto(switchAccount: () => Promise<{ userId: string }>, opts?: { guestGone?: boolean }): Promise<void>;
  /** Kéo dữ liệu máy khác về mỗi `intervalMs` (mặc định 5 phút) khi app đang hiện + mỗi lần app trở lại màn hình. Trả hàm dừng. */
  startPeriodicPull(intervalMs?: number): () => void;
  /**
   * Đăng xuất (máy dùng chung không lộ dữ liệu): đẩy hàng đợi, gọi `logout` (POST /v1/auth/logout), rồi xóa dữ liệu học trên máy.
   * Không đẩy được (offline/lỗi) => 'waiting-network': giữ nguyên mọi thứ, tự hoàn tất khi lần gửi sau thành công
   * (status.signOutPending; xong thì onLocalReset được gọi). KHÔNG có đường "vẫn đăng xuất" làm mất dữ liệu chưa đồng bộ.
   */
  signOut(logout?: () => Promise<unknown>): Promise<SignOutResult>;
  /** Hủy đăng xuất đang chờ. false = đã quá muộn (đang xóa dữ liệu) hoặc không có gì để hủy. */
  cancelSignOut(): boolean;
  /** Đăng xuất nhưng giữ tiến độ trên máy (tài khoản bị khóa) */
  signOutKeepLocal(logout: () => Promise<unknown>): Promise<void>;
  status(): SyncStatus;
  onStatus(cb: (s: SyncStatus) => void): () => void;
  stop(): void;
}
