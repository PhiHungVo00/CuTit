import { PAGE_TOUR_IDS } from '../src/shell/pageTourId';
import { tourKey } from '../src/shell/welcomeFlag';

/**
 * Màn chào lần đầu (Đăng nhập / Tạo tài khoản / Học thử) hiện cho người mới ở trang Học. Các ca e2e cũ không kiểm
 * nó nên được đặt sẵn cờ cho màn chào và hướng dẫn, kể cả ngữ cảnh tự tạo bằng browser.newContext().
 * Ca riêng của màn chào (welcome.spec.ts) dùng storageState rỗng.
 */
export const E2E_ORIGIN = `http://localhost:${Number(process.env.E2E_PORT) || 4173}`;

export const WELCOME_SEEN_STATE = {
  cookies: [],
  origins: [{
    origin: E2E_ORIGIN,
    localStorage: [
      { name: 'becutit.welcome', value: '1' },
      ...['hoc', ...PAGE_TOUR_IDS].map((id) => ({ name: tourKey(id), value: '1' }))
    ]
  }]
};
