/**
 * Màn chào lần đầu (chọn Đăng nhập / Tạo tài khoản / Học thử bằng khách): cờ "đã chọn" theo máy.
 * Khóa riêng, KHÔNG nằm trong deviceSettings: e2e ghi đè `becutit.device` ở nhiều ca, khóa riêng để
 * cấu hình Playwright đặt sẵn một lần cho mọi ca (xem playwright.config.ts).
 */
export const WELCOME_KEY = 'becutit.welcome';

/** Bộ nhớ bị chặn => coi như đã thấy (không nhớ được lựa chọn thì đừng hiện lại mỗi lần mở) */
export function welcomeSeen(): boolean {
  try {
    return globalThis.localStorage?.getItem(WELCOME_KEY) === '1';
  } catch {
    return true;
  }
}

export function markWelcomeSeen(): void {
  try {
    globalThis.localStorage?.setItem(WELCOME_KEY, '1');
  } catch {
    /* chế độ riêng tư: chỉ ẩn trong phiên này */
  }
}
