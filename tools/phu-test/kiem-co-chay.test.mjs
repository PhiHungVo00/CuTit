// node --test tools/phu-test/kiem-co-chay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRequired, countBySpec, main } from './kiem-co-chay.mjs';

const t = (status, resultStatuses) => ({ status, results: resultStatuses.map((s) => ({ status: s })) });

const REPORT = {
  suites: [
    {
      title: 'diligence.spec.ts',
      file: 'diligence.spec.ts',
      specs: [],
      suites: [
        {
          title: 'nhóm',
          file: 'diligence.spec.ts',
          specs: [
            { title: 'a', file: 'diligence.spec.ts', tests: [t('expected', ['passed'])] },
            { title: 'b', file: 'diligence.spec.ts', tests: [t('skipped', ['skipped'])] },
          ],
        },
      ],
    },
    {
      title: 'verified-xp.spec.ts',
      file: 'verified-xp.spec.ts',
      specs: [{ title: 'x', file: 'verified-xp.spec.ts', tests: [t('skipped', ['skipped'])] }],
    },
  ],
};

test('đếm ca chạy và ca bỏ qua theo tệp, kể cả suite lồng', () => {
  const c = countBySpec(REPORT);
  assert.deepEqual(c.get('diligence.spec.ts'), { ran: 1, skipped: 1 });
  assert.deepEqual(c.get('verified-xp.spec.ts'), { ran: 0, skipped: 1 });
});

test('spec toàn skip hoặc vắng mặt ⇒ lỗi; spec có ca chạy ⇒ ổn', () => {
  const { errors } = checkRequired(REPORT, ['e2e/diligence.spec.ts', 'e2e/verified-xp.spec.ts', 'e2e/khong-co.spec.ts']);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /verified-xp/);
  assert.match(errors[1], /khong-co/);
});

test('ca fail vẫn tính là đã chạy (để Playwright báo đỏ riêng)', () => {
  const r = { suites: [{ file: 'a.spec.ts', specs: [{ file: 'a.spec.ts', tests: [t('unexpected', ['failed'])] }] }] };
  assert.deepEqual(checkRequired(r, ['a.spec.ts']).errors, []);
});

test('main: mã thoát 0 / 1 / 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kcc-'));
  const f = join(dir, 'r.json');
  writeFileSync(f, JSON.stringify(REPORT));
  assert.equal(main(['--json', f, 'diligence.spec.ts']).code, 0);
  assert.equal(main(['--json', f, 'verified-xp.spec.ts']).code, 1);
  assert.equal(main(['--json', join(dir, 'khong-co.json'), 'a.spec.ts']).code, 1);
  assert.equal(main(['--json', f]).code, 2);
  assert.equal(main([]).code, 2);
});
