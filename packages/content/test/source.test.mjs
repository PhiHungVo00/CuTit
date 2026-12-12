import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUNDLED, setContentSource, getContentSource, contentRevision, findWord, getCourseWords,
  setRuntimeAppBuild, setLessonMinBuilds, setTestOutMinBuilds, lessonSupported, testOutSupported,
  getCourse, findLesson, getAllSentences, getSentenceItems, getCourseSentences,
} from '../dist/index.js';

afterEach(() => {
  setContentSource(BUNDLED);
  setRuntimeAppBuild(0);
  setLessonMinBuilds({});
  setTestOutMinBuilds({});
});

test('setContentSource thay nguồn, trả về bản mang sẵn khi đặt lại', () => {
  setContentSource({ ...BUNDLED, words: [...BUNDLED.words, { id: 'w9999', vi: 'thử', en: 'test', reviewed: true }] });
  assert.equal(findWord('w9999')?.vi, 'thử');
  assert.equal(getCourseWords().length, BUNDLED.words.length + 1);
  setContentSource(BUNDLED);
  assert.equal(findWord('w9999'), undefined);
  assert.equal(getContentSource(), BUNDLED);
});

test('contentRevision tăng sau mỗi lần đặt', () => {
  const r = contentRevision();
  setContentSource(BUNDLED);
  setContentSource(BUNDLED);
  assert.equal(contentRevision(), r + 2);
});

test('chỉ mục bài học theo nguồn hiện tại, thứ tự unit theo course.units', () => {
  const [u0, u1, ...rest] = BUNDLED.course.units;
  setContentSource({ ...BUNDLED, course: { ...BUNDLED.course, units: [u1, u0, ...rest] } });
  assert.equal(getCourse().units[0].id, u1.id);
  assert.equal(findLesson(u1.lessons[0].id)?.unit.id, u1.id);
});

test('câu: kho cũ s* và câu khóa học cs* tách đúng, gộp đủ', () => {
  assert.equal(getSentenceItems().length + getCourseSentences().length, getAllSentences().length);
  assert.ok(getSentenceItems().every((s) => !s.id.startsWith('cs')));
  assert.ok(getCourseSentences().every((s) => s.id.startsWith('cs')));
});

test('lọc bài theo bản app', () => {
  const [a, b] = BUNDLED.course.units[1].lessons;
  setRuntimeAppBuild(1000000);
  setLessonMinBuilds({ [a.id]: 2000000 });
  assert.equal(lessonSupported(a.id), false);
  assert.equal(lessonSupported(b.id), true);
  setRuntimeAppBuild(0);
  assert.equal(lessonSupported(a.id), true, 'bản dev hỗ trợ mọi bài');
});

test('lọc bộ kiểm tra vượt unit theo bản app', () => {
  setRuntimeAppBuild(5);
  setTestOutMinBuilds({ u1: 9 });
  assert.equal(testOutSupported('u1'), false);
  assert.equal(testOutSupported('u2'), true);
  setRuntimeAppBuild(9);
  assert.equal(testOutSupported('u1'), true);
});
