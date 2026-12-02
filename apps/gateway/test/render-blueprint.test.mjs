import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * render.yaml ở gốc repo (repo CÔNG KHAI): không được chứa giá trị bí mật, chỉ khai biến Gateway thật sự đọc,
 * giữ healthcheck + gói free + AUTH_REQUIRED bật. Kế hoạch: docs/superpowers/plans/2026-12-02-trien-khai-do-an.md Task 2.
 * Đọc YAML bằng tách dòng (không thêm thư viện): mỗi `- key:` kèm đúng một trong value / sync: false / generateValue: true.
 */
const root = new URL('../../../', import.meta.url);
const yaml = readFileSync(new URL('render.yaml', root), 'utf8');

function envVars(text) {
  const out = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const k = /^\s*- key:\s*(\S+)\s*$/.exec(line);
    if (k) {
      cur = { key: k[1] };
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    const v = /^\s+value:\s*(.*)$/.exec(line);
    if (v) cur.value = v[1].replace(/^"(.*)"$/, '$1');
    if (/^\s+sync:\s*false\s*$/.test(line)) cur.sync = false;
    if (/^\s+generateValue:\s*true\s*$/.test(line)) cur.generate = true;
  }
  return out;
}

const vars = envVars(yaml);
const SECRET_RE = /SECRET|SALT|PEPPER|PASS|TOKEN|API_KEY|CREDENTIAL|DATABASE_URL|_USER$/;

test('render.yaml: dịch vụ web free, Singapore, healthcheck /healthz, start bằng dist', () => {
  assert.match(yaml, /^\s+- type: web$/m);
  assert.match(yaml, /^\s+plan: free$/m);
  assert.match(yaml, /^\s+region: singapore$/m);
  assert.match(yaml, /^\s+healthCheckPath: \/healthz$/m);
  assert.match(yaml, /^\s+startCommand: node apps\/gateway\/dist\/index\.js$/m);
  // NODE_ENV=production có cả lúc build: thiếu --prod=false thì pnpm bỏ devDependencies (turbo, tsc) => build gãy
  assert.match(yaml, /buildCommand: corepack pnpm install --frozen-lockfile --prod=false && corepack pnpm turbo run build/);
  assert.doesNotMatch(yaml, /buildCommand:.*corepack enable/);
});

test('render.yaml: mỗi biến có đúng một nguồn giá trị, không trùng tên', () => {
  assert.ok(vars.length > 10);
  const names = vars.map((v) => v.key);
  assert.equal(new Set(names).size, names.length, 'tên biến bị trùng');
  for (const v of vars) {
    const sources = [v.value !== undefined, v.sync === false, v.generate === true].filter(Boolean).length;
    assert.equal(sources, 1, `${v.key}: cần đúng một trong value / sync: false / generateValue: true`);
  }
});

test('render.yaml: biến bí mật KHÔNG có value (chỉ sync: false hoặc generateValue)', () => {
  for (const v of vars.filter((x) => SECRET_RE.test(x.key))) {
    assert.equal(v.value, undefined, `${v.key} là bí mật: không được ghi value trong repo`);
  }
  for (const k of ['JWT_SECRET', 'AUDIT_IP_SALT', 'AUTH_OTP_PEPPER', 'CHAT_BLOB_URL_SECRET']) {
    assert.equal(vars.find((v) => v.key === k)?.generate, true, `${k} phải do Render tự sinh`);
  }
  // Không có chuỗi trông như khóa thật lọt vào tệp
  assert.doesNotMatch(yaml, /postgres(ql)?:\/\/[^\s]*@/);
  assert.doesNotMatch(yaml, /\b(sk-|gsk_|hf_|AIza)[A-Za-z0-9_-]{10,}/);
});

test('render.yaml: production an toàn (AUTH_REQUIRED bật, quản trị tắt, chat bật rõ)', () => {
  const val = (k) => vars.find((v) => v.key === k)?.value;
  assert.equal(val('NODE_ENV'), 'production');
  assert.equal(val('AUTH_REQUIRED'), 'true');
  assert.equal(val('ADMIN_API_ENABLED'), 'false');
  assert.equal(val('CHAT_ENABLED'), 'true');
  // Người dùng chốt 02/12: không tự triển khai, chỉ thủ công từ tag đã kiểm
  assert.match(yaml, /^\s+autoDeployTrigger: "off"$/m);
});

test('render.yaml: chỉ khai biến mà Gateway/.env.example biết (tránh gõ sai tên)', () => {
  const known = [
    readFileSync(new URL('apps/gateway/src/config.ts', root), 'utf8'),
    readFileSync(new URL('apps/gateway/src/providers/identity.ts', root), 'utf8'),
    readFileSync(new URL('.env.example', root), 'utf8')
  ].join('\n');
  // NODE_VERSION, COREPACK_*: biến của nền build. HF_TOKEN, HF_TURN_TTL_SEC: thêm bởi PR #73 (TURN_PROVIDER=hf) —
  // bỏ khỏi danh sách khi #73 đã vào main (kế hoạch Task 0 bước 2).
  const RENDER_ONLY = new Set(['NODE_VERSION', 'COREPACK_ENABLE_DOWNLOAD_PROMPT', 'HF_TOKEN', 'HF_TURN_TTL_SEC']);
  for (const { key } of vars) {
    if (RENDER_ONLY.has(key)) continue;
    assert.ok(new RegExp(`\\b${key}\\b`).test(known), `${key} không có trong config.ts / identity.ts / .env.example`);
  }
});
