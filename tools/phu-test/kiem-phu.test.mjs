// node --test tools/phu-test/kiem-phu.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { kiemPhu, requiredSources, run } from './kiem-phu.mjs';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'kiem-phu-'));
  for (const [p, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

const BASE = {
  'apps/gateway/src/routes/chat.ts': '',
  'apps/gateway/src/routes/chat.test.ts': '',
  'apps/gateway/test/chat.test.mjs': '',
  'apps/admin/src/users/UsersPage.tsx': '',
  'apps/admin/src/users/helper.ts': '',
  'apps/host-shell/src/screens/ho-so/HoSo.tsx': '',
  'apps/host-shell/src/screens/ho-so/HoSo.test.tsx': '',
  'apps/mfe-path/src/screens/Map.tsx': '',
  'apps/host-shell/e2e/ho-so.spec.ts': '',
};

const APP = {
  features: [
    { id: 'ho-so', source: 'apps/host-shell/src/screens/ho-so/HoSo.tsx', tests: ['apps/host-shell/e2e/ho-so.spec.ts'] },
    { id: 'map', source: ['apps/mfe-path/src/screens/Map.tsx'], tests: 'apps/host-shell/e2e/ho-so.spec.ts' },
  ],
};
const ADMIN = {
  features: [
    { id: 'chat', source: 'apps/gateway/src/routes/chat.ts', tests: ['apps/gateway/test/chat.test.mjs'] },
    { id: 'users', source: 'apps/admin/src/users/UsersPage.tsx', tests: ['apps/gateway/test/chat.test.mjs'] },
  ],
};
const data = (a = APP, b = ADMIN) => [
  { file: 'tools/phu-test/app.json', json: a },
  { file: 'tools/phu-test/quan-tri-may-chu.json', json: b },
];

test('requiredSources: chỉ lấy route, *Page/*Workspace của admin, screens; bỏ test và tệp phụ', () => {
  assert.deepEqual(requiredSources(repo(BASE)), [
    'apps/admin/src/users/UsersPage.tsx',
    'apps/gateway/src/routes/chat.ts',
    'apps/host-shell/src/screens/ho-so/HoSo.tsx',
    'apps/mfe-path/src/screens/Map.tsx',
  ]);
});

test('khai báo đủ ⇒ xanh', () => {
  const r = kiemPhu(repo(BASE), data());
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
});

test('tệp nguồn mới chưa khai báo ⇒ đỏ; boQua có lý do ⇒ xanh', () => {
  const root = repo({ ...BASE, 'apps/gateway/src/routes/moi.ts': '', 'apps/mfe-path/src/screens/sub/Phu.tsx': '' });
  const r = kiemPhu(root, data());
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('routes/moi.ts')));
  assert.ok(r.errors.some((e) => e.includes('screens/sub/Phu.tsx')));
  const ok = kiemPhu(root, data({ ...APP, boQua: [{ source: 'apps/mfe-path/src/screens/sub/', lyDo: 'thành phần con' }] },
    { ...ADMIN, boQua: [{ source: 'apps/gateway/src/routes/moi.ts', lyDo: 'tiện ích' }] }));
  assert.deepEqual(ok.errors, []);
});

test('boQua thiếu lyDo ⇒ đỏ', () => {
  const r = kiemPhu(repo(BASE), data({ ...APP, boQua: [{ source: 'x.ts' }] }));
  assert.ok(r.errors.some((e) => e.includes('boQua[0]')));
});

test('source/tests không tồn tại ⇒ đỏ', () => {
  const bad = { features: [...APP.features, { id: 'ma', source: 'khong/co.tsx', tests: ['khong/co.spec.ts'] }] };
  const r = kiemPhu(repo(BASE), data(bad));
  assert.ok(r.errors.some((e) => e.includes('source không tồn tại')));
  assert.ok(r.errors.some((e) => e.includes('test không tồn tại')));
});

test('tests rỗng: đỏ; có "thieu" ⇒ chỉ cảnh báo', () => {
  const noTest = { features: [{ id: 'a', source: 'apps/gateway/src/routes/chat.ts', tests: [] }] };
  assert.ok(kiemPhu(repo(BASE), data(APP, noTest)).errors.some((e) => e.includes('"tests" rỗng')));
  const withReason = { features: [{ id: 'a', source: 'apps/gateway/src/routes/chat.ts', tests: [], thieu: 'chưa có e2e' }] };
  const r = kiemPhu(repo(BASE), data(APP, { ...withReason, features: [...withReason.features, ADMIN.features[1]] }));
  assert.equal(r.errors.length, 0, r.errors.join('\n'));
  assert.equal(r.warnings.length, 1);
});

test('id trùng và thiếu "features" ⇒ đỏ', () => {
  const dup = { features: [APP.features[0], APP.features[0]] };
  assert.ok(kiemPhu(repo(BASE), data(dup)).errors.some((e) => e.includes('id trùng')));
  assert.ok(kiemPhu(repo(BASE), data({}, ADMIN)).errors.some((e) => e.includes('"features"')));
});

test('run: thiếu tệp khai báo ⇒ đỏ; đủ ⇒ xanh', () => {
  const missing = run(repo(BASE));
  assert.equal(missing.ok, false);
  assert.match(missing.lines.join('\n'), /Thiếu tệp khai báo/);
  const full = run(repo({ ...BASE, 'tools/phu-test/app.json': APP, 'tools/phu-test/quan-tri-may-chu.json': ADMIN }));
  assert.equal(full.ok, true, full.lines.join('\n'));
});

test('component ngoài screens/: thiếu test cạnh tệp thì phải khai báo', () => {
  const root = repo({
    ...BASE,
    'apps/mfe-social/src/stories/Story.tsx': '',
    'apps/mfe-social/src/stories/Card.tsx': '',
    'apps/mfe-social/src/stories/Lower.tsx': '',
    'apps/mfe-social/src/stories/lower.test.tsx': '',
    'apps/mfe-social/src/stories/Card.test.tsx': '',
  });
  const r = kiemPhu(root, data());
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('stories/Story.tsx')));
  assert.ok(!r.errors.some((e) => e.includes('stories/Card.tsx')));
  assert.ok(!r.errors.some((e) => e.includes('stories/Lower.tsx')));
});
