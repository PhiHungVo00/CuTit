/**
 * Đọc nhanh bài đang làm dở cho lộ trình (không kéo gói bài tập vào trang chủ).
 * Chỉ để hiện “Làm tiếp”; khi mở bài, `loadSession` mới kiểm kỹ (bộ câu, nội dung, hạn).
 */
export const SAVED_PREFIX = 'cutit:phien-do:v1:';
export const SAVED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function peekSaved(saveKey: string, now = Date.now()): { answered: number; pending: number } | undefined {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SAVED_PREFIX + saveKey);
    if (!raw) return undefined;
    const saved = JSON.parse(raw) as { at?: unknown; state?: { firstTry?: unknown; skipped?: unknown; pending?: unknown } };
    if (typeof saved.at !== 'number' || now - saved.at > SAVED_MAX_AGE_MS || !saved.state) return undefined;
    const { firstTry, skipped, pending } = saved.state;
    const answered = (firstTry && typeof firstTry === 'object' ? Object.keys(firstTry).length : 0) + (Array.isArray(skipped) ? skipped.length : 0);
    return { answered, pending: Array.isArray(pending) ? pending.length : 0 };
  } catch {
    return undefined;
  }
}
