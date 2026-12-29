import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Cấu hình tùy chọn: chạy bài kiểm nhanh trên điện thoại Android và iPhone thật của BrowserStack.
 * Hướng dẫn: docs/kiem-thu/BROWSERSTACK-POLYPANE.md. Khóa đọc từ biến môi trường, không ghi vào repo.
 */
if (!process.env.BROWSERSTACK_USERNAME || !process.env.BROWSERSTACK_ACCESS_KEY) {
  throw new Error(
    'Thiếu biến môi trường BROWSERSTACK_USERNAME hoặc BROWSERSTACK_ACCESS_KEY. Xem docs/kiem-thu/BROWSERSTACK-POLYPANE.md để biết cách lấy và đặt khóa.'
  );
}

const isIos = process.env.BS_TARGET === 'ios';
const baseURL = base.use?.baseURL;
const storageState = base.use?.storageState;

if (isIos && !baseURL) {
  throw new Error('Thiếu baseURL trong cấu hình Playwright gốc.');
}

const iosOrigin = isIos && baseURL ? `http://bs-local.com:${new URL(baseURL).port}` : undefined;
const webServer = iosOrigin && Array.isArray(base.webServer)
  ? base.webServer.map((server) => server.env?.CORS_ORIGIN === baseURL
    ? { ...server, env: { ...server.env, CORS_ORIGIN: iosOrigin } }
    : server)
  : base.webServer;

export default defineConfig({
  ...base,
  webServer,
  testDir: './e2e-browserstack',
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: iosOrigin ?? baseURL,
    locale: 'vi-VN',
    storageState: iosOrigin && storageState && typeof storageState !== 'string'
      ? {
        ...storageState,
        origins: storageState.origins.map((entry) => entry.origin === baseURL
          ? { ...entry, origin: iosOrigin }
          : entry)
      }
      : storageState,
    trace: 'off'
  },
  projects: isIos
    ? [{ name: 'bs-ios', use: { browserName: 'webkit' } }]
    : [{ name: 'bs-android', use: { browserName: 'chromium', channel: 'chrome' } }]
});
