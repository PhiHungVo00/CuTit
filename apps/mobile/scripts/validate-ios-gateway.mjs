// URL API là cấu hình công khai. Không nhận token, mật khẩu hoặc query.
const configuration = process.argv[2] ?? '';
const debug = configuration === 'Debug';
const value = (process.argv[3] ?? '').trim();
const url = value || (debug ? 'http://localhost:4030' : '');
let valid = false;
try {
  const match = /^(https?):\/\/([^/?#]+)(?:\/[^?#]*)?$/i.exec(url);
  const parsed = new URL(url);
  const authority = match?.[2] ?? '';
  valid = Boolean(match
    && !/[\u0000-\u001f\u007f\s\\]/.test(url)
    && !/[?#@]/.test(authority)
    && (parsed.protocol === 'https:' || (debug && parsed.protocol === 'http:'))
    && /^(?:\[[a-f0-9:]+\]|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)(?::[0-9]+)?$/i.test(authority)
    && parsed.hostname && parsed.port !== '0'
    && !parsed.username && !parsed.password);
} catch {
  // Không in URL do người dùng nhập ra log build công khai.
}
if (!configuration || !valid) {
  console.error('iOS requires a valid GATEWAY_URL with HTTPS (HTTP allowed in Debug only).');
  process.exitCode = 1;
}
