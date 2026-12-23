import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  dailyPractice, findLetter, findMedia, findRime, findSyllable, finishedRegularPath, getCourse,
  getContentSource, getLetters, getMedia, getRimes, getSyllables, introChoicePools, introPieceIds,
  introSpellingTwins, introToneSiblings, rimeText, setContentSource,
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

const teach = (kind, id) => ({ type: 'teach', target: { kind, id } });

function withCourse(units, run, entries = {}) {
  const original = getContentSource();
  const source = { ...original, ...entries, course: { ...original.course, units } };
  try {
    setContentSource(source);
    run(source);
  } finally {
    setContentSource(original);
  }
}

const unitWith = (id, exercises, testOut = []) => ({
  id, lessons: [{ id: `${id}l1`, exercises }], testOut,
});

test('nhiễu dùng thứ tự bài học và cập nhật khi đổi nguồn', () => {
  const early = unitWith('u0b', [teach('syllable', 'y29')]);
  const late = unitWith('u0c', ['y5', 'y6', 'y7', 'y8'].map((id) => teach('syllable', id)));
  const target = { kind: 'syllable', id: 'y8' };
  const syllables = [...getSyllables().filter(({ id }) => ['y5', 'y6', 'y7', 'y8'].includes(id)), {
    id: 'y29', text: 'cà', onset: 'l14', rime: 'l1', tone: 'huyen',
  }];
  withCourse([early, late], (source) => {
    assert.deepEqual(new Set(introChoicePools(target)[2]), new Set(['cà', 'kí', 'dê', 'đá']));
    setContentSource({ ...source, course: { ...source.course, units: [late, early] } });
    assert.deepEqual(new Set(introChoicePools(target)[2]), new Set(['kí', 'dê', 'đá']));
  }, { syllables });
});

test('vần đầu có hai nhiễu cùng bài theo lần gặp đầu tiên', () => {
  const target = { kind: 'rime', id: 'r2' };
  const rimes = [
    { id: 'r1', text: 'an' }, { id: 'r2', text: 'ang' },
    { id: 'r3', text: 'en' }, { id: 'r4', text: 'on' },
  ];
  const sameLesson = unitWith('u0b', ['r2', 'r3', 'r4'].map((id) => teach('rime', id)));
  const nextLesson = unitWith('u0c', ['r1', 'r2'].map((id) => teach('rime', id)));
  withCourse([sameLesson, nextLesson], () => {
    assert.deepEqual(introChoicePools(target), [['en', 'on'], []]);
  }, { rimes });
});

test('mảnh ghép theo lần ghép đầu, bỏ mảnh học sau và mảnh chỉ có trong bài kiểm tra', () => {
  const syllable = { id: 'y29', text: 'cang', onset: 'l14', rime: 'r3', tone: 'ngang' };
  const assemble = { type: 'assemble', syllable: syllable.id };
  const rimes = [
    { id: 'r1', text: 'an' }, { id: 'r2', text: 'en' },
    { id: 'r3', text: 'ang' }, { id: 'r4', text: 'on' },
  ];
  const first = unitWith('u0a', [teach('letter', 'l2'), teach('letter', 'l1')], [teach('rime', 'r4'), assemble]);
  const second = unitWith('u0b', [teach('rime', 'r2'), assemble, teach('rime', 'r1'), assemble]);
  withCourse([first, second], () => {
    const { onsets, rimes: pieces } = introPieceIds(syllable);
    assert.deepEqual(new Set(onsets), new Set(['l2', 'l14']));
    assert.deepEqual(new Set(pieces), new Set(['l1', 'r2', 'r3']));
  }, { rimes, syllables: [syllable] });
});

test('tiếng không âm đầu vẫn có phụ âm đã học khi lấy mốc theo vần', () => {
  const syllable = findSyllable('y2');
  const unit = unitWith('u0a', ['l14', 'l3', 'l2'].map((id) => teach('letter', id)));
  withCourse([unit], () => {
    assert.deepEqual(introPieceIds(syllable), { onsets: ['l14'], rimes: ['l3'] });
  });
});

test('tiếng cùng bộ dấu thanh không lọt vào nhiễu nhìn tranh cá', () => {
  const ca = findSyllable('y4');
  const syllables = [...getSyllables(),
    { ...ca, id: 'y29', text: 'cà'.normalize('NFD'), tone: 'huyen' },
    { ...ca, id: 'y30', text: 'cả', onset: 'l15', tone: 'hoi' },
    { ...ca, id: 'y31', text: 'ca', rime: 'l3', tone: 'ngang' },
  ];
  const later = unitWith('u0b', syllables.slice(-3).map(({ id }) => teach('syllable', id)));
  const units = getCourse().units;
  withCourse([units[0], later, ...units.slice(1)], () => {
    const target = { kind: 'syllable', id: ca.id };
    const before = introChoicePools(target);
    assert.deepEqual(new Set(before.flat()), new Set(['bò', 'ò', 'bo']));
    assert.deepEqual(introToneSiblings(ca.id), ['cà']);
    assert.deepEqual(introToneSiblings('y29'), ['cá']);
    assert.deepEqual(introToneSiblings('y2'), []);
    assert.deepEqual(introChoicePools(target), before);
  }, { syllables });
});

test('nhiễu hai tiếng mẫu chỉ gồm ba tiếng mẫu còn lại', () => {
  for (const id of ['y1', 'y4']) {
    const expected = getSyllables().slice(0, 4).filter((entry) => entry.id !== id).map(({ text }) => text);
    assert.deepEqual(new Set(introChoicePools({ kind: 'syllable', id }).flat()), new Set(expected));
  }
});

test('chữ cùng âm trả mã theo nhóm cách viết', () => {
  for (const group of [['c', 'k', 'q'], ['g', 'gh'], ['ng', 'ngh']]) {
    const ids = group.map((glyph) => getLetters().find((entry) => entry.glyph === glyph).id);
    for (const id of ids) {
      assert.deepEqual(new Set(introSpellingTwins(id)), new Set(ids.filter((other) => other !== id)));
    }
  }
  assert.deepEqual(introSpellingTwins('l2'), []);
});

test('u0a giữ nguyên các mục đã duyệt', () => {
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
  for (const [entries, used] of [[getLetters().filter(({ id }) => Number(id.slice(1)) <= 14), usedLetters], [getRimes(), usedRimes], [getSyllables().slice(0, 4), usedSyllables]]) {
    assert.deepEqual(new Set(entries.filter(({ reviewed }) => reviewed).map(({ id }) => id)), used);
  }
});

test('mọi tranh đã duyệt có tệp nguồn đúng băm và dưới 40 kB', async () => {
  const approved = getMedia().filter(({ reviewed }) => reviewed);
  assert.deepEqual(approved.map(({ id }) => id), Array.from({ length: 25 }, (_, i) => `m${i + 1}`));
  for (const { id, file } of approved) {
    const bytes = await readFile(new URL(`../../../tools/media/source/${id}.webp`, import.meta.url));
    assert.equal(file, `${createHash('sha256').update(bytes).digest('hex')}.webp`, id);
    assert.ok(bytes.length < 40_000, `${id}: ${bytes.length} byte`);
  }
});

test('u0a và u0c dạy đủ 29 chữ cái, tiếng mẫu u0c dùng tranh đã duyệt', () => {
  const [vowels, consonants, firstRegular] = getCourse().units;
  assert.deepEqual([vowels.id, consonants.id, firstRegular.id], ['u0a', 'u0c', 'u1']);
  assert.equal(consonants.group, 'intro');
  assert.equal(consonants.reviewed, true);
  assert.equal(consonants.lessons.length, 10);
  assert.equal(consonants.testOut.length, 12);
  const glyphs = [vowels, consonants].flatMap(({ lessons }) => lessons.flatMap(({ exercises }) =>
    exercises.filter(ref => ref.type === 'teach' && ref.target.kind === 'letter')
      .map(({ target }) => findLetter(target.id))
  ));
  assert.ok(glyphs.every(({ reviewed }) => reviewed));
  assert.deepEqual(glyphs.filter(({ kind }) => kind !== 'digraph').map(({ glyph }) => glyph).sort(),
    [...'aăâbcdđeêghiklmnoôơpqrstuưvxy'].sort());
  const examples = consonants.lessons.flatMap(({ exercises }) => exercises
    .filter(ref => ref.type === 'teach' && ref.target.kind === 'syllable').map(({ target }) => findSyllable(target.id)));
  assert.deepEqual(examples.map(({ text }) => text), 'bò cá kí dê đá lá gà ghế hổ mẹ nơ nhà ngô nghé phở tô thỏ rổ sò xe ví giỏ khế chó tre quà'.split(' '));
  for (const { text, rime, reviewed, image } of examples) {
    assert.equal(text, text.normalize('NFC'));
    assert.equal(findLetter(rime).kind, 'vowel');
    assert.equal(reviewed, true);
    if (image) {
      const media = findMedia(image);
      assert.equal(media.reviewed, true);
      assert.ok(media.file);
      assert.ok(media.altVi && media.altEn);
    }
  }
  assert.deepEqual(examples.flatMap(({ image }) => image ? [image] : []), getMedia().map(({ id }) => id));
});

test('người đã xong lộ trình chính vẫn tính xong khi Nhập môn đã duyệt', () => {
  const course = getCourse();
  const done = Object.fromEntries(course.units.filter(({ group }) => group !== 'intro')
    .flatMap(({ lessons }) => lessons.map(({ id }) => [id, true])));
  assert.equal(finishedRegularPath(course, () => true, done, {}), true);
  assert.equal(finishedRegularPath(course, () => true, {}, {}), false);
  assert.ok(dailyPractice(course, () => true).every(({ type }) => ['meaning', 'fill', 'pronoun'].includes(type)));
});
