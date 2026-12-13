/** Cuộc gọi đang diễn ra trên máy này (mỗi người một cuộc gọi một lúc): màn gọi đến dùng để tự từ chối khi bận. */
let active: string | null = null;
export const getActiveCall = () => active;
export const setActiveCall = (id: string | null) => {
  active = id;
};

/*
 * Lỗi #8 thử điện thoại thật: app bị tắt, rút cáp hay mất mạng giữa cuộc gọi thì không gửi được `leave`; mở lại app vẫn bị
 * "Bạn đang trong một cuộc gọi khác". Nên máy NHỚ cuộc gọi đang ở trong (localStorage) và GIỮ một Web Lock suốt cuộc gọi.
 * Lần mở sau (hoặc trước khi gọi tiếp) thấy cuộc đã nhớ mà khóa trống và trang này không chạy cuộc đó → cuộc mồ côi → rời.
 * Khóa trống nghĩa là không tab/cửa sổ nào của trình duyệt này còn giữ cuộc gọi đó, nên không ngắt nhầm cuộc của tab khác.
 * Không có Web Locks thì không đoán: Gateway tự cho rời người mất kết nối WS quá 90 giây (`sweepOffline`).
 */
const KEY = 'cutit.call.joined';
const LOCK = 'cutit-call';
let releaseLock: (() => void) | null = null;

type LockManagerLike = {
  request(name: string, opts: { ifAvailable?: boolean }, cb: (lock: unknown) => unknown): Promise<unknown>;
  request(name: string, cb: (lock: unknown) => unknown): Promise<unknown>;
};
const locks = (): LockManagerLike | undefined =>
  typeof navigator === 'undefined' ? undefined : ((navigator as Navigator & { locks?: LockManagerLike }).locks ?? undefined);

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function write(id: string | null): void {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* chế độ riêng tư / bộ nhớ đầy: bỏ qua, Gateway vẫn có bộ quét dự phòng */
  }
}

/** Gọi ngay khi máy chủ đã xếp ta vào cuộc (startCall/joinCall trả về) */
export function rememberJoinedCall(id: string): void {
  write(id);
  const lm = locks();
  if (!lm || releaseLock) return;
  let release!: () => void;
  const held = new Promise<void>((res) => (release = res));
  releaseLock = release;
  void lm.request(LOCK, () => held).catch(() => undefined);
}

/** Gọi khi đã rời cuộc (gác máy, bị kết thúc, lỗi) */
export function forgetJoinedCall(id: string | null): void {
  if (id && read() === id) write(null);
  releaseLock?.();
  releaseLock = null;
}

/** Rời cuộc gọi mồ côi của lần chạy trước (nếu có). Gọi lúc app có kết nối và trước khi gọi/nhận cuộc mới. */
export async function leaveOrphanCall(leave: (id: string) => Promise<unknown>, except?: string | null): Promise<void> {
  const id = read();
  // `except`: đang vào lại đúng cuộc đó (mở lại màn gọi cũ) thì không rời
  if (!id || id === active || id === except || releaseLock) return;
  const lm = locks();
  if (!lm) return;
  await lm
    .request(LOCK, { ifAvailable: true }, async (lock) => {
      if (!lock || read() !== id || active === id) return;
      try {
        await leave(id);
      } catch {
        /* cuộc đã kết thúc hoặc lỗi mạng: bộ quét của Gateway lo phần còn lại */
      }
      if (read() === id) write(null);
    })
    .catch(() => undefined);
}
