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
  assert.equal(unit.lessons.length, 7);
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

test('mỗi nguyên âm được tô sau nghe chọn, mỗi tiếng được dạy trước khi ghép', () => {
  const { lessons } = getCourse().units[0];
  assert.deepEqual(lessons.map(({ exercises }) => exercises.length), [14, 6, 10, 8, 10, 6, 12]);
  const expectedSyllables = [['y4', 'y1'], [], ['y12', 'y6'], ['y23'], ['y18', 'y13'], []];
  const expectedLessonOnsets = {
    y4: ['l14'],
    y1: ['l14', 'l2'],
    y12: ['l2', 'l14', 'l22'],
    y6: ['l2', 'l14', 'l22', 'l16'],
    y23: ['l2', 'l14', 'l16', 'l22', 'l34'],
    y18: ['l2', 'l14', 'l16', 'l22', 'l34', 'l29'],
    y13: ['l2', 'l14', 'l16', 'l22', 'l29', 'l34', 'l23'],
  };
  const expectedReviewOnsets = {
    y4: ['l2', 'l15', 'l14'],
    y1: ['l14', 'l2'],
    y12: ['l2', 'l14', 'l22'],
    y6: ['l2', 'l14', 'l22', 'l16'],
    y23: ['l2', 'l14', 'l16', 'l22', 'l34'],
    y18: ['l2', 'l14', 'l15', 'l16', 'l17', 'l18', 'l19', 'l20', 'l21', 'l22', 'l23', 'l24', 'l25', 'l26', 'l27', 'l28', 'l30', 'l29'],
    y13: ['l2', 'l14', 'l15', 'l16', 'l17', 'l18', 'l19', 'l20', 'l21', 'l22', 'l24', 'l23'],
  };
  for (const [index, { id: lessonId, exercises }] of lessons.slice(0, 6).entries()) {
    const assemblies = [];
    for (const [position, ref] of exercises.entries()) {
      if (ref.type === 'listenPick') {
        assert.deepEqual(exercises[position + 1], { type: 'trace', glyph: findLetter(ref.target.id).glyph });
      }
      if (ref.type === 'assemble') {
        assemblies.push(ref.syllable);
        const syllable = findSyllable(ref.syllable);
        assert.ok(exercises.slice(0, position).some(({ type, target }) =>
          type === 'teach' && target.kind === 'syllable' && target.id === syllable.id), ref.syllable);
        assert.deepEqual(introPieceIds(syllable, lessonId).onsets, expectedLessonOnsets[ref.syllable], `${lessonId}:${ref.syllable}`);
        // Ôn ngoài bài dùng lần ghép đầu sau khi đã dạy chữ phụ âm (y4/y18/y13 ở u0c), hoặc lần ghép đầu ở u0a.
        assert.deepEqual(introPieceIds(syllable).onsets, expectedReviewOnsets[ref.syllable], `review:${ref.syllable}`);
      }
    }
    assert.deepEqual(assemblies, expectedSyllables[index]);
  }
  assert.deepEqual(lessons[0].exercises.filter(({ type }) => type === 'tone' || type === 'assemble'), [
    { type: 'tone', tone: 'sac', word: 'cá' }, { type: 'assemble', syllable: 'y4' },
    { type: 'tone', tone: 'huyen', word: 'bò' }, { type: 'assemble', syllable: 'y1' },
  ]);
  assert.deepEqual(lessons[6].exercises, [...'aăâeêiyoôơuư'].map((glyph) => ({ type: 'trace', glyph })));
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

test('khi chưa dạy chữ phụ âm nào, ghép trong bài chỉ lấy âm đầu từ tiếng đã teach trước đó', () => {
  const syllables = [
    { id: 'y4', text: 'cá', onset: 'l14', rime: 'l1', tone: 'sac' },
    { id: 'y1', text: 'bò', onset: 'l2', rime: 'l3', tone: 'huyen' },
    { id: 'y6', text: 'dê', onset: 'l16', rime: 'l7', tone: 'ngang' },
    { id: 'y12', text: 'mẹ', onset: 'l22', rime: 'l6', tone: 'nang' },
  ];
  const unit = unitWith('u0a', [
    teach('letter', 'l1'),
    teach('syllable', 'y4'),
    { type: 'pickImage', target: { kind: 'syllable', id: 'y6' } },
    teach('letter', 'l3'),
    teach('syllable', 'y1'),
    { type: 'assemble', syllable: 'y1' },
    teach('syllable', 'y12'),
  ]);
  withCourse([unit], () => {
    assert.deepEqual(introPieceIds(syllables[1], 'u0al1').onsets, ['l14', 'l2']);
    assert.deepEqual(introPieceIds(syllables[1]).onsets, ['l14', 'l2']);
  }, { syllables });
});

test('tiếng cùng bộ dấu thanh không lọt vào nhiễu nhìn tranh cá', () => {
  const ca = findSyllable('y4');
  const syllables = [...getSyllables().slice(0, 4),
    { ...ca, id: 'y9001', text: 'cà'.normalize('NFD'), tone: 'huyen' },
    { ...ca, id: 'y9002', text: 'cả', onset: 'l15', tone: 'hoi' },
    { ...ca, id: 'y9003', text: 'ca', rime: 'l3', tone: 'ngang' },
  ];
  const later = unitWith('u0b', syllables.slice(-3).map(({ id }) => teach('syllable', id)));
  const units = getCourse().units;
  withCourse([units[0], later], () => {
    const target = { kind: 'syllable', id: ca.id };
    const before = introChoicePools(target);
    assert.deepEqual(new Set(before.flat()), new Set(['bò', 'ò', 'bo']));
    assert.deepEqual(introToneSiblings(ca.id), ['cà']);
    assert.deepEqual(introToneSiblings('y9001'), ['cá']);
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

test('u0a chỉ dùng chữ, tiếng và tranh đã duyệt', () => {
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
    if (ref.type === 'assemble') needSyllable(ref.syllable);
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

  assert.deepEqual(usedSyllables, new Set(['y1', 'y2', 'y3', 'y4', 'y6', 'y12', 'y13', 'y18', 'y23']));
  assert.deepEqual(usedMedia, new Set(['m1', 'm2', 'm3', 'm9', 'm10', 'm15', 'm20']));
  assert.deepEqual(usedRimes, new Set());
  assert.deepEqual(usedLetters, new Set([
    ...Array.from({ length: 14 }, (_, i) => `l${i + 1}`), 'l16', 'l22', 'l23', 'l29', 'l34',
  ]));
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
  const [vowels, , consonants] = getCourse().units;
  assert.deepEqual([vowels.id, consonants.id], ['u0a', 'u0c']);
  assert.equal(consonants.group, 'intro');
  assert.equal(consonants.reviewed, true);
  assert.equal(consonants.lessons.length, 12);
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

const toneMarks = { ngang: '', huyen: '\u0300', sac: '\u0301', hoi: '\u0309', nga: '\u0303', nang: '\u0323' };
const vowel = /^[aăâeêioôơuưy]$/u;

function spellSyllable(onset, rime, tone) {
  const letters = [...rime];
  let position = letters.findIndex((letter) => vowel.test(letter));
  assert.notEqual(position, -1, rime);
  // Dấu đặt trên nguyên âm chính, kể cả vần có âm đệm như oe và uy.
  if (rime.startsWith('uyê')) position += 2;
  else if (/^(iê|yê|uô|ươ|oă|o[ae].|u[âê])/u.test(rime)) position += 1;
  assert.ok(Object.hasOwn(toneMarks, tone), tone);
  letters[position] += toneMarks[tone];
  return (onset + letters.join('')).normalize('NFC');
}

test('mọi tiếng Nhập môn ghép đúng chữ, đúng luật chính tả và thanh cuối tắc', () => {
  for (const { id, text, onset, rime, tone } of getSyllables()) {
    const initial = onset === null ? '' : findLetter(onset)?.glyph;
    const ending = rimeText(rime);
    const label = `${id} (${text})`;
    assert.notEqual(initial, undefined, label);
    assert.ok(ending, label);
    assert.equal(spellSyllable(initial, ending, tone), text, label);
    if (/(c|t|p|ch)$/u.test(ending)) assert.ok(tone === 'sac' || tone === 'nang', label);

    const frontVowel = /^[eêiy]/u.test(ending);
    if (initial === 'c' || initial === 'k') assert.equal(initial, frontVowel ? 'k' : 'c', label);
    if (initial === 'g' || initial === 'gh') assert.equal(initial, frontVowel ? 'gh' : 'g', label);
    if (initial === 'ng' || initial === 'ngh') assert.equal(initial, frontVowel ? 'ngh' : 'ng', label);
  }
});

const newIntroCounts = [
  ['u0b', 6, 8], ['u0d', 14, 12], ['u0e', 16, 12], ['u0f', 13, 12], ['u0g', 8, 12],
];
const lessonRefs = ({ lessons }) => lessons.flatMap(({ exercises }) => exercises);

test('bảy chương Nhập môn đứng đúng thứ tự và các chương mới đủ bài, đủ câu vượt cấp', () => {
  const { units } = getCourse();
  assert.deepEqual(units.map(({ id }) => id), ['u0a', 'u0b', 'u0c', 'u0d', 'u0e', 'u0f', 'u0g', 'u1', 'u2', 'u3']);
  assert.deepEqual(units.filter(({ group }) => group === 'intro').map(({ id }) => id),
    ['u0a', 'u0b', 'u0c', 'u0d', 'u0e', 'u0f', 'u0g']);
  for (const [id, lessons, testOut] of newIntroCounts) {
    const unit = units.find((entry) => entry.id === id);
    assert.equal(unit.lessons.length, lessons, id);
    assert.equal(unit.testOut.length, testOut, id);
    const expectedTypes = id === 'u0b' ? { listenPick: 8 } : { listenPick: 6, assemble: 6 };
    const actualTypes = {};
    for (const ref of unit.testOut) actualTypes[ref.type] = (actualTypes[ref.type] ?? 0) + 1;
    assert.deepEqual(actualTypes, expectedTypes, id);
  }
});

test('mỗi vần r1–r115 được dạy đúng một lần trong các chương vần', () => {
  const expected = Array.from({ length: 115 }, (_, index) => `r${index + 1}`);
  assert.deepEqual(getRimes().map(({ id }) => id), expected);
  const units = getCourse().units;
  const taught = units.flatMap((unit) => lessonRefs(unit)
    .filter(({ type, target }) => type === 'teach' && target.kind === 'rime')
    .map(({ target }) => [unit.id, target.id]));
  assert.deepEqual(taught.map(([, id]) => id), expected);
  assert.deepEqual(taught.map(([id]) => id), [
    ...Array(35).fill('u0d'), ...Array(41).fill('u0e'), ...Array(26).fill('u0f'), ...Array(13).fill('u0g'),
  ]);
});

test('mọi tiếng dùng trong năm chương mới có nghĩa tiếng Anh', () => {
  for (const [id] of newIntroCounts) {
    const unit = getCourse().units.find((entry) => entry.id === id);
    for (const ref of [...lessonRefs(unit), ...unit.testOut]) {
      if (ref.type === 'assemble') {
        assert.ok(findSyllable(ref.syllable)?.en?.trim(), `${id}: ${ref.syllable}`);
      } else if (ref.target?.kind === 'syllable') {
        assert.ok(findSyllable(ref.target.id)?.en?.trim(), `${id}: ${ref.target.id}`);
      } else if (ref.type === 'tone') {
        assert.ok(getSyllables().some(({ text, en, tone }) => text === ref.word && tone === ref.tone && en?.trim()),
          `${id}: ${ref.word}`);
      }
    }
  }
});
