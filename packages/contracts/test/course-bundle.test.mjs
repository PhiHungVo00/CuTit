import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getCourse, getCourseWords, getAllSentences, getLetters, getRimes, getSyllables, getMedia, getSituations, getStories, getDialogues,
} from '@vietlearning/content';
import {
  AUTHORING_CONTENT_KINDS, ContentBundleSchema, ContentManifestSchema, CourseOrderSchema, ID_PREFIX,
  SentenceBankSchema, draftSchemaFor, lessonMinAppBuild, MIN_APP_BUILD_BY_TYPE, schemaFor, UnitPackSchema,
} from '@vietlearning/contracts/course';

const bundle = {
  course: getCourse(),
  words: getCourseWords(),
  sentences: getAllSentences(),
  letters: getLetters(),
  rimes: getRimes(),
  syllables: getSyllables(),
  media: getMedia(),
  situations: getSituations(),
  stories: getStories(),
  dialogues: getDialogues(),
};

test('toàn bộ nội dung viết tay qua ContentBundleSchema', () => {
  const r = ContentBundleSchema.safeParse(bundle);
  assert.ok(r.success, JSON.stringify(r.error?.issues.slice(0, 5)));
});

test('chỉ bài tô chữ cần bản app mới, bài khác chạy ở mọi bản app', () => {
  for (const unit of getCourse().units) for (const lesson of unit.lessons) assert.equal(lessonMinAppBuild(lesson), lesson.exercises.some((e) => e.type === 'trace') ? MIN_APP_BUILD_BY_TYPE.trace : 0, lesson.id);
});

test('dạng bài lạ làm lessonMinAppBuild ném lỗi', () => {
  assert.throws(() => lessonMinAppBuild({ exercises: [{ type: 'khongCo' }] }));
});

test('manifest từ chối hash không phải 64 ký tự hex', () => {
  const ok = {
    version: 1,
    publishedAt: new Date().toISOString(),
    units: { u1: { hash: 'a'.repeat(64), order: 0, lessons: { 'u1-l1': 0 }, testOut: 0 } },
    shared: { hash: 'b'.repeat(64) },
  };
  assert.ok(ContentManifestSchema.safeParse(ok).success);
  assert.equal(ContentManifestSchema.safeParse({ ...ok, shared: { hash: 'xyz' } }).success, false);
  assert.equal(
    ContentManifestSchema.safeParse({ ...ok, units: { u1: { ...ok.units.u1, hash: 'a'.repeat(63) } } }).success,
    false,
  );
});

test('draftSchemaFor bỏ id và reviewed; schemaFor giữ lại', () => {
  const word = { vi: 'mèo', en: 'cat' };
  assert.ok(draftSchemaFor('word').safeParse(word).success);
  assert.equal(schemaFor('word').safeParse(word).success, false);
  assert.ok(schemaFor('word').safeParse({ ...word, id: 'w1', reviewed: false }).success);
  // course không có `reviewed`
  assert.ok(draftSchemaFor('course').safeParse({ unitIds: ['u1'] }).success);
  assert.ok(CourseOrderSchema.safeParse({ id: 'vi-a1', unitIds: ['u1'] }).success);
  assert.equal(CourseOrderSchema.safeParse({ id: 'vi-a1', unitIds: [] }).success, false);
});

test('mọi loại có schema; mọi loại trừ course có tiền tố riêng, không trùng', () => {
  for (const kind of AUTHORING_CONTENT_KINDS) assert.ok(schemaFor(kind));
  const prefixes = Object.values(ID_PREFIX);
  assert.equal(new Set(prefixes).size, prefixes.length);
  assert.equal(Object.keys(ID_PREFIX).length, AUTHORING_CONTENT_KINDS.length - 1);
});

test('mã hiện có khớp tiền tố đã định', () => {
  const idRe = (kind) => new RegExp(`^${ID_PREFIX[kind]}\\d+`);
  for (const w of getCourseWords()) assert.match(w.id, idRe('word'));
  for (const s of getStories()) assert.match(s.id, idRe('story'));
  for (const s of getSituations()) assert.match(s.id, idRe('situation'));
  for (const d of getDialogues()) assert.match(d.id, /^d/);
  for (const u of getCourse().units) assert.match(u.id, idRe('unit'));
});

test('UnitPackSchema nhận unit + mục riêng', () => {
  const unit = getCourse().units[0];
  assert.ok(UnitPackSchema.safeParse({ unit, items: { words: getCourseWords().slice(0, 2) } }).success);
});

test('SentenceBankSchema hỗ trợ showInBuilder tùy chọn và tương thích bản cũ', () => {
  const base = {
    level: 1,
    topic: 'Chào hỏi',
    tokens: [{ text: 'Chào', tag: 'V' }, { text: 'bạn', tag: 'O' }],
    accepted: [[0, 1]],
    translation: 'Hello friend.',
  };
  assert.ok(draftSchemaFor('sentence').safeParse(base).success);
  assert.ok(draftSchemaFor('sentence').safeParse({ ...base, showInBuilder: true }).success);
  assert.ok(draftSchemaFor('sentence').safeParse({ ...base, showInBuilder: false }).success);
  assert.equal(draftSchemaFor('sentence').safeParse({ ...base, showInBuilder: 'yes' }).success, false);
  assert.ok(SentenceBankSchema.safeParse({ ...base, id: 'cs99', reviewed: true, showInBuilder: true }).success);
  // App cũ chưa biết trường mới: z.object mặc định strip khóa lạ nên vẫn parse được
  const parsed = SentenceBankSchema.omit({ showInBuilder: true }).safeParse({
    ...base,
    id: 'cs99',
    reviewed: true,
    showInBuilder: true,
  });
  assert.ok(parsed.success);
  assert.equal('showInBuilder' in parsed.data, false);
});
