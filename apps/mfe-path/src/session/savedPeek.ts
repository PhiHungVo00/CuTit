/**
 * Đọc nhanh bài đang làm dở cho lộ trình (không kéo gói bài tập vào trang chủ).
 * Chỉ để hiện “Làm tiếp”; khi mở bài, `loadSession` mới kiểm kỹ (bộ câu, nội dung, hạn).
 */
export const SAVED_PREFIX = 'cutit:phien-do:v1:';
export const SAVED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** Bản dự phòng trong bộ nhớ (khi máy chặn lưu); Host xóa qua khóa này khi đăng xuất. */
export const SAVED_MEMORY_KEY = 'cutit:phien-do:memory';
/** Đuôi dấu bộ câu theo miền: đổi miền thì phiên cũ không dùng lại. */
export const dialectTag = (dialect: string) => '#mien:' + dialect;

export function peekSaved(saveKey: string, dialect?: string, now = Date.now()): { answered: number; pending: number; pos: number } | undefined {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SAVED_PREFIX + saveKey);
    if (!raw) return undefined;
    const saved = JSON.parse(raw) as { fp?: unknown; at?: unknown; state?: { firstTry?: unknown; skipped?: unknown; pending?: unknown; pos?: number } };
    if (typeof saved.at !== 'number' || now - saved.at > SAVED_MAX_AGE_MS || !saved.state) return undefined;
    if (dialect && (typeof saved.fp !== 'string' || !saved.fp.endsWith(dialectTag(dialect)))) return undefined;
    const { firstTry, skipped, pending, pos } = saved.state;
    const answered = (firstTry && typeof firstTry === 'object' ? Object.keys(firstTry).length : 0) + (Array.isArray(skipped) ? skipped.length : 0);
    return { answered, pending: Array.isArray(pending) ? pending.length : 0, pos: Number.isInteger(pos) ? Math.max(0, pos ?? 0) : 0 };
  } catch {
    return undefined;
  }
}
