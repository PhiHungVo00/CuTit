import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  dailyPractice, findLetter, findMedia, findRime, findSyllable, finishedRegularPath, getCourse,
  getLetters, getMedia, getRimes, getSyllables, introChoicePools, rimeText,
} from '../dist/index.js';

test('tra tiếng và vần một nguyên âm trong kho Nhập môn', () => {
  assert.equal(findSyllable('y1')?.text, 'bò');
  assert.equal(rimeText('l1'), 'a');
});

test('u0a đã duyệt đứng đầu khóa, có bài mẫu nguyên âm với tranh', () => {
  const unit = getCourse().units[0];
  assert.equal(unit.id, 'u0a');
  assert.equal(unit.group, 'intro');
  assert.equal(unit.reviewed, true);
  assert.equal(unit.lessons.length, 6);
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

test('u0a chỉ đánh dấu duyệt các mục nó thực dùng; mục thừa vẫn để nháp', async () => {
  const unit = getCourse().units.find(({ id }) => id === 'u0a');
  assert.ok(unit);
  const usedLetters = new Set();
  const usedRimes = new Set();
  const usedSyllables = new Set();
  const usedMedia = new Set();

  const needLetter = (id) => {
    const letter = findLetter(id);
    assert.ok(letter, `thiếu chữ ${id}`);
    assert.equal(letter.reviewed, true, `chữ ${id} phải được duyệt`);
    usedLetters.add(id);
  };
  const needRime = (id) => {
    if (id.startsWith('l')) return needLetter(id);
    const rime = findRime(id);
    assert.ok(rime, `thiếu vần ${id}`);
    assert.equal(rime.reviewed, true, `vần ${id} phải được duyệt`);
    usedRimes.add(id);
  };
  const needSyllable = (id) => {
    const syllable = findSyllable(id);
    assert.ok(syllable, `thiếu tiếng ${id}`);
    assert.equal(syllable.reviewed, true, `tiếng ${id} phải được duyệt`);
    usedSyllables.add(id);
    if (syllable.onset) needLetter(syllable.onset);
    needRime(syllable.rime);
    if (syllable.image) {
      const media = findMedia(syllable.image);
      assert.ok(media, `thiếu tranh ${syllable.image}`);
      assert.equal(media.reviewed, true, `tranh ${syllable.image} phải được duyệt`);
      usedMedia.add(media.id);
    }
  };

  for (const ref of [...unit.lessons.flatMap(({ exercises }) => exercises), ...unit.testOut]) {
    if (!('target' in ref)) continue;
    if (ref.target.kind === 'letter') needLetter(ref.target.id);
    else if (ref.target.kind === 'syllable') {
      needSyllable(ref.target.id);
      if (ref.type === 'pickImage') {
        const options = introChoicePools(ref.target).flat();
        for (const syllable of getSyllables().filter(({ text }) => options.includes(text))) needSyllable(syllable.id);
      }
    }
    else if (ref.target.kind === 'rime') needRime(ref.target.id);
  }

  assert.deepEqual(usedSyllables, new Set(['y1', 'y2', 'y3', 'y4']));
  assert.deepEqual(usedMedia, new Set(['m1', 'm2']));
  for (const [entries, used] of [[getLetters(), usedLetters], [getRimes(), usedRimes], [getSyllables(), usedSyllables], [getMedia(), usedMedia]]) {
    assert.deepEqual(new Set(entries.filter(({ reviewed }) => reviewed).map(({ id }) => id)), used);
  }
  assert.deepEqual(
    getMedia().filter((m) => usedMedia.has(m.id)).map(({ id, file }) => [id, file]),
    [
      ['m1', `${createHash('sha256').update(await readFile(new URL('../../../tools/media/source/m1.webp', import.meta.url))).digest('hex')}.webp`],
      ['m2', `${createHash('sha256').update(await readFile(new URL('../../../tools/media/source/m2.webp', import.meta.url))).digest('hex')}.webp`],
    ],
  );
});

test('người đã xong lộ trình chính vẫn tính xong khi Nhập môn đã duyệt', () => {
  const course = getCourse();
  const done = Object.fromEntries(course.units.filter(({ id }) => id !== 'u0a')
    .flatMap(({ lessons }) => lessons.map(({ id }) => [id, true])));
  assert.equal(finishedRegularPath(course, () => true, done, {}), true);
  assert.equal(finishedRegularPath(course, () => true, {}, {}), false);
  assert.ok(dailyPractice(course, () => true).every(({ type }) => ['meaning', 'fill', 'pronoun'].includes(type)));
});
