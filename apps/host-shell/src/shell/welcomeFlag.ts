/**
 * Màn chào lần đầu (học thử, xem hướng dẫn hoặc tài khoản): cờ "đã chọn" theo máy.
 * Khóa riêng, KHÔNG nằm trong deviceSettings: e2e ghi đè `becutit.device` ở nhiều ca, khóa riêng để
 * cấu hình Playwright đặt sẵn một lần cho mọi ca (xem playwright.config.ts).
 */
export const WELCOME_KEY = 'becutit.welcome';
export const TOUR_KEY = 'becutit.learner-tour';
const FIRST_OPEN_KEY = 'becutit.first-open';
export type LearnerIntro = 'welcome' | 'replay';

/** Gọi một lần khi mở tài liệu, trước khi ghi gì: máy chưa có khóa becutit.* nào là lần mở đầu. */
export function claimFirstGuidance(): boolean {
  try {
    const first = !Object.keys(localStorage).some(key => key.startsWith('becutit.'));
    localStorage.setItem(FIRST_OPEN_KEY, '1');
    return first;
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
