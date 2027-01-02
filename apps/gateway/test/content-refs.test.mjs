import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLED } from '@vietlearning/content';
import { brokenRefs, collectRefs, exerciseRefs } from '../dist/services/content/refs.js';

test('brokenRefs(BUNDLED) rỗng', () => {
  assert.deepEqual(brokenRefs(BUNDLED), []);
});

test('bài trỏ tới w99999 cho đúng một lỗi', () => {
  const unit = structuredClone(BUNDLED.course.units[1]);
  unit.lessons[0].exercises = [{ type: 'meaning', word: 'w99999', dir: 'vi-en' }];
  const bundle = { ...BUNDLED, course: { ...BUNDLED.course, units: [BUNDLED.course.units[0], unit, ...BUNDLED.course.units.slice(2)] } };
  assert.deepEqual(brokenRefs(bundle), [{ from: unit.id, to: 'w99999' }]);
});

test('collectRefs: đủ tham chiếu của từng loại', () => {
  assert.deepEqual(collectRefs('course', { id: 'vi-a1', unitIds: ['u1', 'u2'] }).map((r) => r.id), ['u1', 'u2']);
  assert.deepEqual(collectRefs('syllable', { onset: 'l3', rime: 'r2', image: 'm1' }), [
    { kind: 'letter', id: 'l3' },
    { kind: 'rime', id: 'r2' },
    { kind: 'media', id: 'm1' }
  ]);
  assert.deepEqual(collectRefs('syllable', { onset: null, rime: 'l1' }), [{ kind: 'letter', id: 'l1' }]);
  assert.deepEqual(collectRefs('word', { image: 'm5' }), [{ kind: 'media', id: 'm5' }]);
  assert.deepEqual(collectRefs('story', { unit: 'u1' }), [{ kind: 'unit', id: 'u1' }]);
  assert.deepEqual(collectRefs('sentence', {}), []);
});

test('exerciseRefs: mọi dạng bài hiện có đều được xử lý, ref ẩn danh ra rỗng', () => {
  const samples = [
    { type: 'meaning', word: 'w1', dir: 'vi-en' }, { type: 'listen', word: 'w1' }, { type: 'fill', sentence: 's1', blank: 0 },
    { type: 'build', sentence: 'cs1' }, { type: 'tone', tone: 'sac', word: 'w2' }, { type: 'pronoun', pair: 'h1' },
    { type: 'dialect', entry: 'd1', region: 'south' }, { type: 'speak', sentence: 's2' }, { type: 'situation', situation: 'hs1' },
    { type: 'story', story: 'st1' }, { type: 'teach', target: { kind: 'letter', id: 'l1' } },
    { type: 'pickImage', target: { kind: 'word', id: 'w3' } }, { type: 'listenPick', target: { kind: 'rime', id: 'r1' } },
    { type: 'assemble', syllable: 'y1' }, { type: 'trace', glyph: 'a' }, { type: 'traceLetter', letter: 'l1' }
  ];
  for (const s of samples) assert.doesNotThrow(() => exerciseRefs(s));
  assert.equal(exerciseRefs({ type: 'pronoun', pair: 'h1' }).length, 0);
  assert.deepEqual(exerciseRefs({ type: 'trace', glyph: 'a' }), []);
  assert.deepEqual(exerciseRefs({ type: 'traceLetter', letter: 'l1' }), [{ kind: 'letter', id: 'l1' }]);
  assert.throws(() => exerciseRefs({ type: 'moiLa' }));
});
