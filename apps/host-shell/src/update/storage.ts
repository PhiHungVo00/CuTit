import type { AppChannel } from '@vietlearning/contracts/api';

export const STATE_KEY = 'becutit.update';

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
