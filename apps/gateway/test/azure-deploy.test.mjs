import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** deploy/azure (repo CÔNG KHAI): không bí mật, Gateway chỉ nghe 127.0.0.1, service siết quyền. Kế hoạch: 2026-12-04-gateway-azure.md Task 2. */
const root = new URL('../../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const envText = read('deploy/azure/gateway.env.example');
const service = read('deploy/azure/becutit-gateway.service');
const bootstrap = read('deploy/azure/bootstrap.sh');
const config = read('apps/gateway/src/config.ts');

const env = {};
for (const line of envText.split(/\r?\n/)) {
  const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
  if (m) env[m[1]] = m[2];
}

test('gateway.env.example chỉ khai tên biến Gateway biết', () => {
  assert.ok(Object.keys(env).length > 20);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.ts') ? [readFileSync(`${d}/${e.name}`, 'utf8')] : []));
  const src = walk(fileURLToPath(new URL('apps/gateway/src', root))).join('\n');
  for (const k of Object.keys(env)) {
    assert.match(src, new RegExp(`\\b${k}\\b`), `${k} không có trong code Gateway`);
  }
});

test('gateway.env.example không có giá trị bí mật', () => {
  const secret = /^(JWT_SECRET|AUDIT_IP_SALT|AUTH_OTP_PEPPER|CHAT_BLOB_URL_SECRET|DATABASE_URL|HF_TOKEN|MAIL_SMTP_PASS|TURN_STATIC_CREDENTIAL)$|_API_KEY$/;
  const keys = Object.keys(env).filter((k) => secret.test(k));
  assert.ok(keys.length >= 10);
  for (const k of keys) assert.equal(env[k], '', `${k} phải để trống`);
});

test('Gateway chỉ nghe ở 127.0.0.1, cấu hình production', () => {
  assert.equal(env.HOST, '127.0.0.1');
  assert.equal(env.PORT, '4000');
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.AUTH_REQUIRED, 'true');
  assert.equal(env.CHAT_ENABLED, 'true');
  assert.equal(env.ADMIN_API_ENABLED, 'false');
  assert.equal(env.MAIL_PROVIDER, 'gmail-smtp');
});

test('mọi thư mục Gateway ghi đều nằm trong ReadWritePaths', () => {
  assert.match(env.BLOB_DIR, /^\/var\/lib\/becutit\//);
  assert.match(env.TTS_AUDIO_DIR, /^\/var\/lib\/becutit\//);
  assert.match(service, /^ReadWritePaths=\/var\/lib\/becutit$/m);
});

test('service chạy bằng user riêng, có siết quyền', () => {
  for (const l of ['User=becutit', 'NoNewPrivileges=true', 'ProtectSystem=strict', 'Restart=always', 'EnvironmentFile=/etc/becutit/gateway.env', 'ExecStart=/usr/bin/node apps/gateway/dist/index.js']) {
    assert.ok(service.includes(l), `thiếu ${l}`);
  }
});

test('bootstrap tắt SSH mật khẩu và chỉ mở OpenSSH', () => {
  assert.match(bootstrap, /PasswordAuthentication no/);
  assert.match(bootstrap, /ufw allow OpenSSH/);
  assert.doesNotMatch(bootstrap, /ufw allow (4000|80|443)\b/);
});
