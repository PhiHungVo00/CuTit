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
    for (const page of ['index.html', 'en/index.html', 'tai-apk/index.html', 'en/tai-apk/index.html']) {
      const lang = page.startsWith('en/') ? 'en' : 'vi';
      const html = await server.transformIndexHtml('/' + page, readFileSync(page, 'utf8'));
      const links = [...html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href).filter((href) => href.startsWith(expected));
      expect(links.sort()).toEqual(['', 'ho-so', 'quyen-rieng-tu', 'xoa-tai-khoan', 'gop-y']
        .map((route) => `${expected}/${route}?lang=${lang}`).sort());
    }
  } finally {
    await server.close();
  }
});

it('giữ query và hash từ địa chỉ app khi thêm ngôn ngữ', async () => {
  const { renderBody } = await import('../src/render');
  const html = renderBody('home', 'en', {
    appOrigin: 'https://app.example.org/?tab=dang-ky&lang=vi#form',
    siteOrigin: 'https://example.org',
    apk: null
  });
  expect(html).toContain('href="https://app.example.org/?tab=dang-ky&amp;lang=en#form"');
  expect(html).toContain('href="https://app.example.org/ho-so?tab=dang-ky&amp;lang=en#form"');
});
