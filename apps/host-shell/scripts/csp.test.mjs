import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cspFor, inlineScriptHashes, readCsp, withCsp } from './csp.mjs';

/** CSP của bản web (kế hoạch SaaS S4.3): sinh lúc build, đặt trong dist/_headers cho Cloudflare Pages. */
const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const directives = (csp) => {
  const entries = csp.split(';').map(d => d.trim()).filter(Boolean).map(d => d.split(/\s+/));
  // A repeated directive would otherwise be collapsed by Object.fromEntries,
  // hiding a conflicting policy (browsers use the first occurrence).
  assert.equal(new Set(entries.map(([name]) => name)).size, entries.length, 'không có chỉ thị CSP lặp');
  return Object.fromEntries(entries.map(([name, ...values]) => [name, values]));
};

// Assert the complete source-token allowlist, not a substring or only the
// presence of one permitted origin. Extra hosts/directives are also failures.
function assertGatewayPolicy(csp, { gateway, socket, hashes = [], sentry = [] }) {
  assert.deepEqual(directives(csp), {
    'default-src': ["'none'"],
    'script-src': ["'self'", ...hashes, 'blob:'],
    'worker-src': ["'self'", 'blob:'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'connect-src': ["'self'", 'blob:', gateway, socket, 'wss://generativelanguage.googleapis.com', ...sentry],
    'img-src': ["'self'", 'data:', 'blob:', gateway],
    'media-src': ["'self'", 'data:', 'blob:', gateway],
    'font-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  });
}

test('mã băm đúng từng ký tự của script nội tuyến, bỏ qua script có src', () => {
  const html = '<script>\n var a = 1;\n</script><script type="module" crossorigin src="/assets/app.js"></script><script>b()</script>';
  assert.deepEqual(inlineScriptHashes(html), [sha('\n var a = 1;\n'), sha('b()')]);
});

test('script chỉ từ chính nó, mã băm và worklet blob; không unsafe', () => {
  const csp = cspFor({ gateway: 'https://api.example.com', hashes: [sha('b()')] });
  // The complete explicit allowlist also excludes accounts.google.com and any frame-src directive.
  assertGatewayPolicy(csp, { gateway: 'https://api.example.com', socket: 'wss://api.example.com', hashes: [sha('b()')] });
});

test('kết nối, ảnh, âm thanh chỉ tới Gateway và Google (gọi trực tiếp); WebSocket theo đúng giao thức của Gateway', () => {
  assertGatewayPolicy(cspFor({ gateway: 'https://api.example.com', hashes: [] }),
    { gateway: 'https://api.example.com', socket: 'wss://api.example.com' });
  assertGatewayPolicy(cspFor({ gateway: 'http://localhost:4000', hashes: [] }),
    { gateway: 'http://localhost:4000', socket: 'ws://localhost:4000' });
});

test('có DSN Sentry thì được gửi lỗi tới đúng máy chủ đó, không kèm khóa trong DSN', () => {
  assertGatewayPolicy(cspFor({ gateway: 'https://api.example.com', hashes: [], sentryDsn: 'https://khoa@o1.ingest.us.sentry.io/2' }),
    { gateway: 'https://api.example.com', socket: 'wss://api.example.com', sentry: ['https://o1.ingest.us.sentry.io'] });
  assertGatewayPolicy(cspFor({ gateway: 'https://api.example.com', hashes: [], sentryDsn: '' }),
    { gateway: 'https://api.example.com', socket: 'wss://api.example.com' });
});

test('CSP kiểm đủ nguồn: không lọt host gần giống, nguồn ngoài, chỉ thị lặp hoặc frame ngoài', () => {
  const options = { gateway: 'https://api.example.com', socket: 'wss://api.example.com' };
  const valid = cspFor({ gateway: options.gateway, hashes: [] });
  assertGatewayPolicy(valid, options);
  const rejected = [
    'https://api.example.com.evil.invalid',
    'https://api.example.com@evil.invalid',
    'https://evil.invalid/path/https://api.example.com',
    'https://api.example.com/extra',
  ];
  // Replacing the token OR appending another source after the legitimate token
  // must fail. The older "contains the allowed origin" tests missed the latter.
  for (const directive of ['img-src', 'media-src']) {
    for (const url of rejected) {
      const changed = (append) => valid.split('; ').map(d => d.startsWith(`${directive} `)
        ? (append ? `${d} ${url}` : d.replace(options.gateway, url)) : d).join('; ');
      assert.throws(() => assertGatewayPolicy(changed(true), options), { code: 'ERR_ASSERTION' });
      assert.throws(() => assertGatewayPolicy(changed(false), options), { code: 'ERR_ASSERTION' });
    }
  }
  assert.throws(() => assertGatewayPolicy(`${valid}; frame-src https://evil.invalid`, options), { code: 'ERR_ASSERTION' });
  assert.throws(() => assertGatewayPolicy(`connect-src https://evil.invalid; ${valid}`, options), { code: 'ERR_ASSERTION' });
  assert.throws(() => assertGatewayPolicy(valid.replace("font-src 'self'", "font-src 'self' https://accounts.google.com"), options), { code: 'ERR_ASSERTION' });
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
  assert.deepEqual(directives(cspFor({ gateway: 'https://api.example.com', hashes: [] }))['connect-src'],
    ["'self'", 'blob:', 'https://api.example.com', 'wss://api.example.com', origin]);
});

test('index.html xuống dòng kiểu Windows vẫn ra đúng mã băm: trình duyệt đổi CRLF thành LF trước khi so', () => {
  assert.deepEqual(inlineScriptHashes('<script>\r\n var a = 1;\r\n</script>'), [sha('\n var a = 1;\n')]);
});
