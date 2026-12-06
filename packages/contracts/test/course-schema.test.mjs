import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COURSE, COURSE_WORDS, LETTERS, MEDIA, RIMES, SYLLABLES,
  findLetter, findMedia, findSyllable, findWord, rimeText, teachTargetText,
} from '@vietlearning/content';
import {
  CourseWordSchema, ExerciseRefSchema, LetterSchema, MediaAssetSchema, RimeSchema,
  SyllableSchema, UnitSchema,
} from '@vietlearning/contracts/course';

test('mọi unit hiện có qua UnitSchema', () => {
  for (const unit of COURSE.units) {
    const result = UnitSchema.safeParse(unit);
    assert.ok(result.success, `${unit.id}: ${JSON.stringify(result.error?.issues)}`);
  }
});

test('words.json qua CourseWordSchema', () => {
  for (const word of COURSE_WORDS) {
    const result = CourseWordSchema.safeParse(word);
    assert.ok(result.success, `${word.id}: ${JSON.stringify(result.error?.issues)}`);
  }
});

test('từ chối ref lạ', () => {
  assert.equal(ExerciseRefSchema.safeParse({ type: 'xyz' }).success, false);
});

test('assemble cần syllable', () => {
  assert.equal(ExerciseRefSchema.safeParse({ type: 'assemble' }).success, false);
});

for (const [name, entries, schema] of [
  ['letters', LETTERS, LetterSchema],
  ['rimes', RIMES, RimeSchema],
  ['syllables', SYLLABLES, SyllableSchema],
  ['media', MEDIA, MediaAssetSchema],
]) {
  test(`${name}.json đúng schema và không trùng mã`, () => {
    assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
    for (const entry of entries) {
      const result = schema.safeParse(entry);
      assert.ok(result.success, `${entry.id}: ${JSON.stringify(result.error?.issues)}`);
    }
  });
}

test('dữ liệu Nhập môn và bài tập chỉ trỏ tới mục có thật', () => {
  for (const syllable of SYLLABLES) {
    if (syllable.onset !== null) assert.ok(findLetter(syllable.onset), syllable.id);
    assert.ok(rimeText(syllable.rime), syllable.id);
  }
  for (const entry of [...SYLLABLES, ...COURSE_WORDS]) {
    if (entry.image !== undefined) assert.ok(findMedia(entry.image), entry.id);
  }
  for (const unit of COURSE.units) {
    const refs = [...unit.testOut, ...unit.lessons.flatMap(({ exercises }) => exercises)];
    for (const ref of refs) {
      if (ref.type === 'assemble') assert.ok(findSyllable(ref.syllable), ref.syllable);
      if (ref.type === 'teach' || ref.type === 'pickImage' || ref.type === 'listenPick') {
        const { kind, id } = ref.target;
        assert.ok(teachTargetText(ref.target), `${kind}:${id}`);
        if (ref.type === 'pickImage') {
          const target = kind === 'word' ? findWord(id) : findSyllable(id);
          assert.ok(target?.image && findMedia(target.image), `${kind}:${id}`);
        }
      }
    }
  }
});
