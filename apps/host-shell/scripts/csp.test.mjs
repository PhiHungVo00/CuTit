import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cspFor, inlineScriptHashes, readCsp, withCsp } from './csp.mjs';

/** CSP của bản web (kế hoạch SaaS S4.3): sinh lúc build, đặt trong dist/_headers cho Cloudflare Pages. */
const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const directives = (csp) => Object.fromEntries(csp.split('; ').map((d) => { const [name, ...values] = d.split(' '); return [name, values]; }));

test('mã băm đúng từng ký tự của script nội tuyến, bỏ qua script có src', () => {
  const html = '<script>\n var a = 1;\n</script><script type="module" crossorigin src="/assets/app.js"></script><script>b()</script>';
  assert.deepEqual(inlineScriptHashes(html), [sha('\n var a = 1;\n'), sha('b()')]);
});

test('script chỉ từ chính nó, mã băm và worklet blob; không unsafe', () => {
  const csp = cspFor({ gateway: 'https://api.example.com', hashes: [sha('b()')] });
  const d = directives(csp);
  assert.deepEqual(d['script-src'], ["'self'", sha('b()'), 'blob:']);
  assert.deepEqual(d['default-src'], ["'none'"]);
  assert.deepEqual(d['object-src'], ["'none'"]);
  assert.deepEqual(d['frame-ancestors'], ["'none'"]);
  assert.ok(!csp.includes('accounts.google.com'));
  assert.equal(d['frame-src'], undefined);
});

test('kết nối, ảnh, âm thanh chỉ tới Gateway và Google (gọi trực tiếp); WebSocket theo đúng giao thức của Gateway', () => {
  const https = directives(cspFor({ gateway: 'https://api.example.com', hashes: [] }));
  assert.deepEqual(https['connect-src'], ["'self'", 'blob:', 'https://api.example.com', 'wss://api.example.com', 'wss://generativelanguage.googleapis.com']);
  assert.ok(https['img-src'].includes('https://api.example.com'));
  assert.ok(https['media-src'].includes('https://api.example.com'));
  const http = directives(cspFor({ gateway: 'http://localhost:4000', hashes: [] }));
  assert.ok(http['connect-src'].includes('ws://localhost:4000'));
});

test('có DSN Sentry thì được gửi lỗi tới đúng máy chủ đó, không kèm khóa trong DSN', () => {
  const d = directives(cspFor({ gateway: 'https://api.example.com', hashes: [], sentryDsn: 'https://khoa@o1.ingest.us.sentry.io/2' }));
  assert.equal(d['connect-src'].at(-1), 'https://o1.ingest.us.sentry.io');
  assert.ok(!cspFor({ gateway: 'https://api.example.com', hashes: [], sentryDsn: '' }).includes('sentry'));
});

test('withCsp thêm CSP vào khối /* và giữ nguyên các header đang có; readCsp đọc lại được', () => {
  const headers = '# ghi chú\n/assets/*\n  Cache-Control: immutable\n\n/*\n  X-Content-Type-Options: nosniff\n';
  const out = withCsp(headers, "default-src 'none'");
  assert.equal(out, "# ghi chú\n/assets/*\n  Cache-Control: immutable\n\n/*\n  Content-Security-Policy: default-src 'none'\n  X-Content-Type-Options: nosniff\n");
  assert.equal(readCsp(out), "default-src 'none'");
});

test('withCsp báo lỗi khi không có khối /* hoặc dòng vượt 2 000 ký tự của Cloudflare Pages', () => {
  assert.throws(() => withCsp('/assets/*\n  A: b\n', "default-src 'none'"), /khối \/\*/);
  assert.throws(() => withCsp('/*\n  A: b\n', 'x'.repeat(2000)), /2000/);
});

test('gọi trực tiếp: CSP cho nối đúng máy chủ mà Gateway trả về (e2e giả WebSocket nên không thấy CSP chặn)', () => {
  const live = readFileSync(new URL('../../gateway/src/providers/live.ts', import.meta.url), 'utf8');
  const { origin } = new URL(/LIVE_URL = '([^']+)'/.exec(live)[1]);
  assert.ok(directives(cspFor({ gateway: 'https://api.example.com', hashes: [] }))['connect-src'].includes(origin));
});

test('index.html xuống dòng kiểu Windows vẫn ra đúng mã băm: trình duyệt đổi CRLF thành LF trước khi so', () => {
  assert.deepEqual(inlineScriptHashes('<script>\r\n var a = 1;\r\n</script>'), [sha('\n var a = 1;\n')]);
});
