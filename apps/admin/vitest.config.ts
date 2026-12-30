import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    css: false,
    // Máy CI chạy chung với test Gateway nên biểu mẫu nhiều ô (page-guide) từng mất 5,7 giây, vượt mặc định 5 giây.
    testTimeout: 20_000
  }
});
