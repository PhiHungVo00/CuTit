/**
 * Màn chào lần đầu (học thử, xem hướng dẫn hoặc tài khoản): cờ "đã chọn" theo máy.
 * Khóa riêng, KHÔNG nằm trong deviceSettings: e2e ghi đè `becutit.device` ở nhiều ca, khóa riêng để
 * cấu hình Playwright đặt sẵn một lần cho mọi ca (xem playwright.config.ts).
 */
export const WELCOME_KEY = 'becutit.welcome';
export const TOUR_KEY = 'becutit.learner-tour';
const FIRST_OPEN_KEY = 'becutit.first-open';
export type LearnerIntro = 'welcome' | 'replay';

/** Chạy một lần khi mở tài liệu, trước khi đồng bộ tài khoản hoặc ghi tùy chọn ngôn ngữ. */
export async function claimFirstGuidance(): Promise<boolean> {
  try {
    const storage = globalThis.localStorage;
    const existingKeys = [
      WELCOME_KEY, TOUR_KEY, 'becutit.learner', 'becutit.progress', 'becutit.device',
      'becutit.theme', 'becutit.auth', 'becutit.sync',
    ];
    const returning = existingKeys.some(key => storage.getItem(key) !== null) ||
      Object.keys(storage).some(key => key.startsWith('becutit.tour.'));
    const claim = () => {
      if (storage.getItem(FIRST_OPEN_KEY) !== null) return false;
      storage.setItem(FIRST_OPEN_KEY, '1');
      return !returning;
    };
    return navigator.locks ? await navigator.locks.request(FIRST_OPEN_KEY, claim) : claim();
  } catch {
    return false;
  }
}

export function tourKey(id: string): string {
  return id === 'hoc' ? TOUR_KEY : `becutit.tour.${id}`;
}

export function markWelcomeSeen(): void {
  markSeen(WELCOME_KEY);
}

export function markTourSeen(id = 'hoc'): void {
  markSeen(tourKey(id));
}

function markSeen(key: string): void {
  try {
    globalThis.localStorage?.setItem(key, '1');
  } catch {
    /* chế độ riêng tư: chỉ ẩn trong phiên này */
  }
}
