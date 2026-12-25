import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Cấu hình tùy chọn: chạy bài kiểm nhanh trên điện thoại Android THẬT của BrowserStack.
 * Hướng dẫn: docs/kiem-thu/BROWSERSTACK-POLYPANE.md. Khóa đọc từ biến môi trường, không ghi vào repo.
 */
if (!process.env.BROWSERSTACK_USERNAME || !process.env.BROWSERSTACK_ACCESS_KEY) {
  throw new Error(
    'Thiếu biến môi trường BROWSERSTACK_USERNAME hoặc BROWSERSTACK_ACCESS_KEY. Xem docs/kiem-thu/BROWSERSTACK-POLYPANE.md để biết cách lấy và đặt khóa.'
  );
}

export default defineConfig({
  ...base,
  testDir: './e2e-browserstack',
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: base.use?.baseURL,
    locale: 'vi-VN',
    storageState: base.use?.storageState,
    trace: 'off'
  },
  projects: [{ name: 'bs-android', use: { browserName: 'chromium', channel: 'chrome' } }]
});
