import test from 'node:test';
import assert from 'node:assert/strict';
import { getCourse, getLetters, introChoicePools, findMedia, findSyllable, rimeText } from '../dist/index.js';

test('tra tiếng và vần một nguyên âm trong kho Nhập môn', () => {
  assert.equal(findSyllable('y1')?.text, 'bò');
  assert.equal(rimeText('l1'), 'a');
});

test('u0a đứng đầu khi bật học liệu nháp và có bài mẫu nguyên âm với tranh', () => {
  const unit = getCourse().units[0];
  assert.equal(unit.id, 'u0a');
  assert.equal(unit.group, 'intro');
  assert.equal(unit.reviewed, false);
  assert.equal(unit.testOut.length, 8);
  const usedVowels = new Set(unit.lessons.flatMap(({ exercises }) =>
    exercises.filter(({ type, target }) => type === 'listenPick' && target.kind === 'letter').map(({ target }) => target.id)
  ));
  assert.deepEqual(usedVowels, new Set(getLetters().filter(({ kind }) => kind === 'vowel').map(({ id }) => id)));
  const practice = unit.lessons[0].exercises;
  assert.equal(practice[0].type, 'teach');
  const images = practice.filter(({ type }) => type === 'pickImage').map(({ target }) => findMedia(findSyllable(target.id).image));
  assert.deepEqual(images.map(({ altVi }) => altVi), ['Con cá', 'Con bò']);
});

test('chữ đầu tiên vẫn có đủ nhiễu để thành câu nhiều lựa chọn', () => {
  const [pool] = introChoicePools({ kind: 'letter', id: 'l1' });
  assert.ok(pool.length >= 2);
  assert.ok(!pool.includes('a'));
});
