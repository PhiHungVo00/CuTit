import { createHash } from 'node:crypto';

/**
 * Content-Security-Policy của bản web (kế hoạch SaaS S4.3). Chỉ đi qua header HTTP (dist/_headers của Cloudflare Pages và
 * `vite preview`), KHÔNG dùng <meta>: bản Capacitor tự chèn script cầu nối nên <meta> có thể làm hỏng APK trên WebView cũ.
 */
const GOOGLE = 'https://accounts.google.com/gsi/';
/** Gọi trực tiếp: app nối thẳng WebSocket tới Google bằng mã tạm (LIVE_URL ở gateway/src/providers/live.ts) */
const GEMINI_LIVE = 'wss://generativelanguage.googleapis.com';
/** Cloudflare Pages bỏ dòng dài hơn 2 000 ký tự trong _headers */
const MAX_LINE = 2000;

/** Mã băm từng script nội tuyến trong HTML đã build. Đổi CRLF thành LF như trình duyệt, nếu không bản build trên Windows bị chặn script. */
export function inlineScriptHashes(html) {
  return [...html.replace(/\r\n?/g, '\n').matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
}

/**
 * @param {{ gateway: string, hashes: string[], sentryDsn?: string }} options gateway: gốc của Gateway, vd. https://api.example.com;
 *   sentryDsn: VITE_SENTRY_DSN, bỏ trống khi bản build không báo lỗi. App gọi thêm máy chủ nào khác thì thêm vào đây.
 */
export function cspFor({ gateway, hashes, sentryDsn }) {
  const sentry = sentryDsn ? ` https://${new URL(sentryDsn).host}` : '';
  return [
    "default-src 'none'",
    // blob: cho AudioWorklet thu âm (packages/audio-dsp AudioCaptureBridge nạp mã từ Blob)
    ['script-src', "'self'", ...hashes, 'blob:', `${GOOGLE}client`].join(' '),
    "worker-src 'self' blob:",
    // Thuộc tính style nội tuyến do React đặt lúc vẽ và do nút đăng nhập Google
    `style-src 'self' 'unsafe-inline' ${GOOGLE}style`,
    // blob: chỉ đọc lại dữ liệu trang tự tạo (ảnh, âm thanh đã tải), không đi ra mạng
    `connect-src 'self' blob: ${gateway} ${gateway.replace(/^http/, 'ws')} ${GOOGLE} ${GEMINI_LIVE}${sentry}`,
    `img-src 'self' data: blob: ${gateway}`,
    `media-src 'self' data: blob: ${gateway}`,
    "font-src 'self'",
    "manifest-src 'self'",
    `frame-src ${GOOGLE}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}

/** Thêm CSP vào khối `/*` của tệp _headers */
export function withCsp(headers, csp) {
  const line = `  Content-Security-Policy: ${csp}`;
  if (line.length > MAX_LINE) throw new Error(`CSP dài ${line.length} ký tự, Cloudflare Pages chỉ nhận ${MAX_LINE}`);
  if (!/^\/\*\r?$/m.test(headers)) throw new Error('_headers thiếu khối /*');
  return headers.replace(/^\/\*(\r?\n)/m, (block, eol) => `${block}${line}${eol}`);
}

export function readCsp(headers) {
  return /^\s+Content-Security-Policy: (.+?)\r?$/m.exec(headers)?.[1];
}
