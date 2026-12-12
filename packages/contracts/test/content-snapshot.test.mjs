import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUNDLED } from '@vietlearning/content';
import { contentHash, assembleBundle, splitToFiles, stableStringify, sha256 } from '../../../tools/content/lib.mjs';

const release = JSON.parse(readFileSync(new URL('../../content/src/data/release.json', import.meta.url), 'utf8'));

test('release.json: contentHash khớp băm tính lại từ BUNDLED (đổi data/** thì phải chạy pnpm content:snapshot)', () => {
  assert.equal(release.contentHash, contentHash(BUNDLED));
});

test('release.json: có đủ trường, bảng build chỉ giữ mục > 0', () => {
  assert.ok(Number.isInteger(release.version) && release.version >= 0);
  assert.ok(!Number.isNaN(Date.parse(release.publishedAt)));
  for (const m of [release.lessonMinBuilds, release.testOutMinBuilds]) {
    for (const v of Object.values(m)) assert.ok(Number.isInteger(v) && v > 0);
  }
});

test('contentHash không phụ thuộc thứ tự mục, nhưng phụ thuộc nội dung và thứ tự unit', () => {
  const rev = { ...BUNDLED, words: [...BUNDLED.words].reverse() };
  assert.equal(contentHash(rev), contentHash(BUNDLED));
  const edited = { ...BUNDLED, words: BUNDLED.words.map((w, i) => (i === 0 ? { ...w, vi: `${w.vi}x` } : w)) };
  assert.notEqual(contentHash(edited), contentHash(BUNDLED));
  const swapped = { ...BUNDLED, course: { ...BUNDLED.course, units: [...BUNDLED.course.units].reverse() } };
  assert.notEqual(contentHash(swapped), contentHash(BUNDLED));
});

test('ráp gói ↔ chia tệp: bundle → gói theo unit → ráp lại ra cùng contentHash', () => {
  // chia thô: mỗi unit một gói chỉ có unit, mọi mục vào gói dùng chung (đủ để thử assemble giữ thứ tự `order`)
  const units = new Map();
  const manifest = { version: 1, publishedAt: new Date().toISOString(), units: {}, shared: { hash: '' } };
  BUNDLED.course.units.forEach((unit, order) => {
    const pack = { unit, items: {} };
    const hash = sha256(stableStringify(pack));
    units.set(hash, pack);
    manifest.units[unit.id] = { hash, order, lessons: {}, testOut: 0 };
  });
  const { course: _c, ...items } = BUNDLED;
  const sharedHash = sha256(stableStringify(items));
  units.set(sharedHash, items);
  manifest.shared.hash = sharedHash;
  const bundle = assembleBundle(manifest, units);
  assert.equal(contentHash(bundle), contentHash(BUNDLED));
  assert.deepEqual(bundle.course.units.map((u) => u.id), BUNDLED.course.units.map((u) => u.id));
  const files = splitToFiles(bundle);
  assert.ok(files.has('course/unit-1.json') && files.has('sentences.json') && files.has('course/sentences.json'));
  assert.ok(files.get('sentences.json').every((s) => !s.id.startsWith('cs')));
});
