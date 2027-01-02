/**
 * Màn chào lần đầu (học thử, xem hướng dẫn hoặc tài khoản): cờ "đã chọn" theo máy.
 * Khóa riêng, KHÔNG nằm trong deviceSettings: e2e ghi đè `becutit.device` ở nhiều ca, khóa riêng để
 * cấu hình Playwright đặt sẵn một lần cho mọi ca (xem playwright.config.ts).
 */
export const WELCOME_KEY = 'becutit.welcome';
export const TOUR_KEY = 'becutit.learner-tour';
export type LearnerIntro = 'welcome' | 'tour' | 'replay';

/** Bộ nhớ bị chặn => coi như đã thấy (không nhớ được lựa chọn thì đừng hiện lại mỗi lần mở) */
export function welcomeSeen(): boolean {
  return seen(WELCOME_KEY);
}

export function tourKey(id: string): string {
  return id === 'hoc' ? TOUR_KEY : `becutit.tour.${id}`;
}

export function tourSeen(id = 'hoc'): boolean {
  return seen(tourKey(id));
}

function seen(key: string): boolean {
  try {
    return globalThis.localStorage?.getItem(key) === '1';
  } catch {
    return true;
  }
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
