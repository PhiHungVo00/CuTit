import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** deploy/azure (repo CÔNG KHAI): không bí mật, Gateway chỉ nghe 127.0.0.1, service siết quyền. Kế hoạch: 2026-12-04-gateway-azure.md Task 2. */
const root = new URL('../../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const envText = read('deploy/azure/gateway.env.example');
const service = read('deploy/azure/becutit-gateway.service');
const bootstrap = read('deploy/azure/bootstrap.sh');
const update = read('deploy/azure/update.sh');
const genSecrets = existsSync(new URL('deploy/azure/gen-secrets.sh', root)) ? read('deploy/azure/gen-secrets.sh') : '';
const readme = read('deploy/azure/README.md');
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
  const secret = /^(JWT_SECRET|AUDIT_IP_SALT|AUTH_OTP_PEPPER|CHAT_BLOB_URL_SECRET|DATABASE_URL|HF_TOKEN|MAIL_SMTP_PASS|TURN_STATIC_CREDENTIAL|R2_ACCESS_KEY_ID|R2_SECRET_ACCESS_KEY|ADMIN_MFA_KEY|ADMIN_JWT_SECRET|ADMIN_BLOB_URL_SECRET|CF_TURN_API_TOKEN)$|_API_KEY$/;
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

test('khóa không đi qua dòng lệnh của sudo (sudo ghi cả dòng lệnh vào auth.log)', () => {
  // Hướng dẫn cũ `sudo sed -i "s|..|$(openssl rand ..)|"` đưa khóa vào log của sudo và `ps`.
  for (const [ten, text] of [['gateway.env.example', envText], ['README.md', readme]]) {
    assert.doesNotMatch(text, /sudo[^\n]*\$\(openssl/, `${ten} còn ghép khóa vào lệnh sudo`);
    assert.match(text, /sudo \/opt\/becutit\/gen-secrets\.sh/, `${ten} phải chỉ sang gen-secrets.sh`);
  }
  // gen-secrets.sh: openssl in ra ống dẫn, không có lệnh ngoài nào nhận khóa làm tham số.
  assert.match(genSecrets, /openssl rand -base64 48 \| tr -d/);
  assert.doesNotMatch(genSecrets, /\bsed\b|\becho "\$v"|set -x/);
  assert.match(bootstrap, /install -m 0700 -o root -g root "\$here\/gen-secrets\.sh" \/opt\/becutit\/gen-secrets\.sh/);
});

test('/opt/becutit (chứa update.sh) chỉ root ghi được', () => {
  // Thư mục thuộc becutit => user dịch vụ thay được update.sh rồi chạy mã bằng root ở lần `sudo update.sh` sau.
  assert.doesNotMatch(bootstrap, /-o "\$APP_USER"[^\n]*\/opt\/becutit/);
  assert.match(bootstrap, /install -d -m 0755 -o root -g root \/opt\/becutit \/opt\/becutit\/releases/);
  assert.match(bootstrap, /chown -R root:root \/opt\/becutit\/releases/);
  assert.match(bootstrap, /install -m 0755 -o root -g root "\$here\/update\.sh"/);
  // update.sh tự từ chối khi chạy root trên thư mục không thuộc root / ai cũng ghi được / là symlink.
  assert.match(update, /stat -c %u/);
  assert.match(update, /8#022/);
  assert.match(update, /tar --no-same-owner/);
  // Gateway vẫn chỉ ghi ở /var/lib/becutit.
  assert.doesNotMatch(service, /ReadWritePaths=[^\n]*\/opt/);
});

test('/etc/becutit thuộc root để user dịch vụ không cài tệp/symlink cho root', () => {
  assert.doesNotMatch(bootstrap, /-o "\$APP_USER"[^\n]*\/etc\/becutit/);
  assert.match(bootstrap, /install -d -m 0750 -o root -g "\$APP_USER" \/etc\/becutit/);
});

test('bản phát hành chứa chỉ mục, ảnh Fluent và giấy phép, không gom toàn bộ data/', () => {
  const { files } = JSON.parse(read('apps/gateway/package.json'));
  assert.ok(files.includes('data/fluent-index.json'));
  assert.ok(files.includes('data/fluent'));
  assert.ok(!files.includes('data'));
  assert.match(read('apps/gateway/data/fluent/LICENSE'), /MIT License/);
  const catalog = JSON.parse(read('apps/gateway/data/fluent-index.json'));
  assert.ok(catalog.length > 0);
  for (const { file } of catalog) assert.ok(read('apps/gateway/data/fluent/' + file).includes('<svg'), file);
});

test('mẫu Azure tắt cờ thử nghiệm và để Gateway chọn mặc định cho nhà cung cấp tùy chọn', () => {
  for (const flag of ['DILIGENCE_ENABLED', 'FRIEND_CHALLENGES_ENABLED', 'PRIVATE_EVENTS_ENABLED', 'PRIVATE_EVENT_SHARING_ENABLED', 'ADMIN_API_ENABLED']) {
    assert.equal(env[flag], 'false', flag);
  }
  for (const key of ['CONTENT_TTS_PROVIDER', 'CONTENT_AI_IMPORT_ENABLED', 'PUSH_PROVIDER', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) {
    assert.equal(env[key], '', key);
  }
  assert.equal(env.BLOB_PROVIDER, 'fs');
});

test('gói Azure chứa journal và các migration mà runbook yêu cầu áp trên Neon', () => {
  const { files } = JSON.parse(read('apps/gateway/package.json'));
  const { entries } = JSON.parse(read('apps/gateway/drizzle/meta/_journal.json'));
  assert.ok(files.includes('drizzle'));
  const documentedTags = new Set(Array.from(readme.matchAll(/^\| `([^`]+)` \|/gm), ([, tag]) => tag));
  for (const { tag } of entries.filter(({ idx }) => idx >= 13)) {
    assert.ok(read(`apps/gateway/drizzle/${tag}.sql`).trim(), tag);
    assert.ok(documentedTags.has(tag), `Bảng migration trong README thiếu ${tag}`);
  }
  const total = entries.length;
  const first = entries[0].tag.split('_')[0];
  const last = entries.at(-1).tag.split('_')[0];
  assert.ok(readme.includes(`${total} migration (\`${first}\`–\`${last}\`)`), 'Tổng số và khoảng migration trong README phải khớp journal');
  assert.match(readme, new RegExp(`DB trống chạy đủ ${total}\\.`));
  assert.ok(readme.includes(`\`Migration đã áp: ${total}/${total}\``), 'Số migration trong ví dụ --check phải khớp journal');
});
