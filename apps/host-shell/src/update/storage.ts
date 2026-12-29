import type { AppChannel } from '@vietlearning/contracts/api';

export const STATE_KEY = 'becutit.update';

export interface SavedMaintenanceNotice {
  message: { vi: string; en: string };
  startsAt: string;
  endsAt: string;
}

export interface ServiceNoticeSnapshot {
  maintenance: SavedMaintenanceNotice | null;
  aiPaused: boolean;
}

const EMPTY_SERVICE: ServiceNoticeSnapshot = { maintenance: null, aiPaused: false };
const MAX_TIMEOUT_MS = 2_147_483_647;

/** Khi engine chưa tải, chỉ đọc các trường cần để nhận ra một yêu cầu đã lưu. */
export function hasSavedRequirement(build: number, channel: AppChannel): boolean {
  try {
    const response = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null')?.lastResponse;
    return response?.channel === channel && response.status === 'update_required'
      && Number.isSafeInteger(response.minBuild) && build < response.minBuild;
  } catch {
    return false;
  }
}

function parseMaintenance(raw: unknown): SavedMaintenanceNotice | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as { message?: { vi?: unknown; en?: unknown }; startsAt?: unknown; endsAt?: unknown };
  const vi = typeof m.message?.vi === 'string' ? m.message.vi.trim() : '';
  const en = typeof m.message?.en === 'string' ? m.message.en.trim() : '';
  if (!vi || !en || vi.length > 280 || en.length > 280) return null;
  if (typeof m.startsAt !== 'string' || typeof m.endsAt !== 'string') return null;
  const s = Date.parse(m.startsAt);
  const e = Date.parse(m.endsAt);
  if (!Number.isFinite(s) || !Number.isFinite(e) || s >= e) return null;
  return { message: { vi, en }, startsAt: m.startsAt, endsAt: m.endsAt };
}

/** Đọc trạng thái bảo trì / tạm ngưng AI đã lưu trong bộ nhớ máy (dùng khi offline hoặc engine chưa tải). */
export function readSavedServiceStatus(channel: AppChannel): ServiceNoticeSnapshot {
  try {
    const response = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null')?.lastResponse;
    if (!response || response.channel !== channel) return EMPTY_SERVICE;
    return {
      maintenance: parseMaintenance(response.maintenance),
      aiPaused: response.aiPaused === true
    };
  } catch {
    return EMPTY_SERVICE;
  }
}

/** Trả thông báo bảo trì khi `nowMs` nằm trong khoảng [startsAt, endsAt). */
export function activeMaintenanceOf(
  m: SavedMaintenanceNotice | null | undefined,
  nowMs: number
): SavedMaintenanceNotice | null {
  if (!m) return null;
  const s = Date.parse(m.startsAt);
  const e = Date.parse(m.endsAt);
  return Number.isFinite(s) && Number.isFinite(e) && nowMs >= s && nowMs < e ? m : null;
}

/** Số ms tới mốc bắt đầu hoặc kết thúc kế tiếp của thông báo bảo trì; null nếu không còn mốc nào. */
export function nextMaintenanceDelayMs(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined,
  nowMs: number
): number | null {
  if (!startsAt || !endsAt) return null;
  const s = Date.parse(startsAt);
  const e = Date.parse(endsAt);
  if (!Number.isFinite(s) || !Number.isFinite(e) || s >= e || nowMs >= e) return null;
  const target = nowMs < s ? s : e;
  return Math.min(MAX_TIMEOUT_MS, Math.max(100, target - nowMs));
}
