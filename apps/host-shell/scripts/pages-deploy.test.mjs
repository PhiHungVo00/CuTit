import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

/**
 * Bản web trên Cloudflare Pages (kế hoạch docs/superpowers/plans/2026-12-02-trien-khai-do-an.md Task 3).
 * Pages chỉ bật chế độ SPA (mọi đường dẫn => index.html) khi KHÔNG có 404.html ở gốc bản build.
 */
const pub = new URL('../public/', import.meta.url);

test('public/: không có 404.html (giữ chế độ SPA của Pages) và không có _redirects tự viết', () => {
  assert.equal(existsSync(new URL('404.html', pub)), false);
  assert.equal(existsSync(new URL('_redirects', pub)), false);
});

test('public/_headers: cache lâu cho /assets/*, không cache dài sw.js/index.html', () => {
  const h = readFileSync(new URL('_headers', pub), 'utf8');
  assert.match(h, /^\/assets\/\*\r?\n\s+Cache-Control: public, max-age=31536000, immutable/m);
  assert.doesNotMatch(h, /^\/(sw\.js|index\.html)/m);
  assert.doesNotMatch(h, /immutable[\s\S]*^\/\*\r?\n\s+Cache-Control/m, '/* không được đặt Cache-Control (sẽ đè lên sw.js)');
});
