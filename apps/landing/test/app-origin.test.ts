import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { afterEach, expect, it, vi } from 'vitest';

// Playwright luôn đặt URL riêng; ở đây kiểm cả khi chưa cấu hình gì.
afterEach(() => vi.unstubAllEnvs());

it.each([
  [undefined, 'http://localhost:3000'],
  ['https://app.example.org/', 'https://app.example.org']
] as const)('các liên kết mở đúng app học khi LANDING_APP_ORIGIN=%s', async (origin, expected) => {
  vi.stubEnv('LANDING_APP_ORIGIN', origin);
  const server = await createServer({
    configFile: resolve('vite.config.ts'),
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }
  });
  try {
    for (const page of ['index.html', 'en/index.html']) {
      const html = await server.transformIndexHtml('/' + page, readFileSync(page, 'utf8'));
      expect(html).toContain(`data-cta="web" href="${expected}/"`);
      expect(html).toContain(`data-nav="login" href="${expected}/ho-so"`);
      for (const route of ['quyen-rieng-tu', 'xoa-tai-khoan', 'gop-y']) {
        expect(html).toContain(`href="${expected}/${route}"`);
      }
    }
  } finally {
    await server.close();
  }
});
