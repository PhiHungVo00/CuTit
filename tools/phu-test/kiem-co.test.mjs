// node --test tools/phu-test/kiem-co.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ciE2eFlags, flagsOn, missingFlags, run, splitJobs } from './kiem-co.mjs';

const PHAT_HANH = `
env:
  VITE_CHAT_ENABLED: 'true'
  VITE_DILIGENCE_ENABLED: "true"
  VITE_OFF_ENABLED: 'false'
  # VITE_COMMENTED_ENABLED: 'true'
  VITE_GATEWAY_URL: https://x
`;

const CI = `
name: CI
jobs:
  core:
    runs-on: ubuntu-latest
    env:
      VITE_SENTRY_DSN: x
    steps:
      - run: pnpm build
  mobile-e2e:
    env:
      VITE_CHAT_ENABLED: 'true'
    steps:
      - run: playwright test
  co-bat:
    steps:
      - name: e2e
        env:
          VITE_DILIGENCE_ENABLED: 'true'
        run: playwright test
`;

test('flagsOn: chỉ lấy cờ true, bỏ chú thích và cờ false', () => {
  assert.deepEqual([...flagsOn(PHAT_HANH)].sort(), ['VITE_CHAT_ENABLED', 'VITE_DILIGENCE_ENABLED']);
});

test('splitJobs tách đúng từng job', () => {
  assert.deepEqual(Object.keys(splitJobs(CI)), ['core', 'mobile-e2e', 'co-bat']);
});

test('ciE2eFlags ghi job nào bật cờ nào', () => {
  const map = ciE2eFlags(CI);
  assert.deepEqual(map.get('VITE_CHAT_ENABLED'), ['mobile-e2e']);
  assert.deepEqual(map.get('VITE_DILIGENCE_ENABLED'), ['co-bat']);
});

test('cờ chỉ bật ở job không phải e2e thì không tính', () => {
  const ci = CI.replace("VITE_SENTRY_DSN: x", "VITE_DILIGENCE_ENABLED: 'true'")
    .replace("          VITE_DILIGENCE_ENABLED: 'true'\n        run: playwright test", '        run: playwright test');
  assert.deepEqual(missingFlags(PHAT_HANH, ci), ['VITE_DILIGENCE_ENABLED']);
});

test('đủ cờ ⇒ không thiếu; thiếu cờ ⇒ báo đúng cờ', () => {
  assert.deepEqual(missingFlags(PHAT_HANH, CI), []);
  const more = `${PHAT_HANH}  VITE_NEW_ENABLED: 'true'\n`;
  assert.deepEqual(missingFlags(more, CI), ['VITE_NEW_ENABLED']);
});

test('run trên thư mục tạm: đỏ khi thiếu, xanh khi đủ', () => {
  const root = mkdtempSync(join(tmpdir(), 'kiem-co-'));
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(join(root, '.github/workflows/phat-hanh.yml'), `${PHAT_HANH}  VITE_NEW_ENABLED: 'true'\n`);
  writeFileSync(join(root, '.github/workflows/ci.yml'), CI);
  const bad = run(root);
  assert.equal(bad.ok, false);
  assert.match(bad.lines.join('\n'), /VITE_NEW_ENABLED/);
  writeFileSync(join(root, '.github/workflows/phat-hanh.yml'), PHAT_HANH);
  assert.equal(run(root).ok, true);
});

test('repo thật: mọi cờ phát hành đều được bật ở một job e2e của ci.yml', () => {
  const real = run();
  assert.equal(real.ok, true, real.lines.join('\n'));
});
