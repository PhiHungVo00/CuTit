import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

export default defineConfig({
  ...baseConfig,
  testDir: './e2e-khung',
  workers: 1,
  use: { ...baseConfig.use, trace: 'off' },
  projects: [{ name: 'khung', use: { channel: 'chrome', locale: 'vi-VN' } }]
});
