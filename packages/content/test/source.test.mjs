import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUNDLED, setContentSource, getContentSource, contentRevision, findWord, getCourseWords,
  setRuntimeAppBuild, setLessonMinBuilds, setTestOutMinBuilds, lessonSupported, testOutSupported,
  getCourse, findLesson, getAllSentences, getSentenceItems, getCourseSentences, isSentenceInBuilder,
  withPublished, localizeText, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, diligenceDigest, verifiedXpDigest,
} from '../dist/index.js';

afterEach(() => {
  setContentSource(BUNDLED);
  setRuntimeAppBuild(0);
  setLessonMinBuilds({});
  setTestOutMinBuilds({});
});

import { appPageBaseHash } from '../dist/pages/appPages.js';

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

test('câu: showInBuilder bật câu cs* và ẩn câu s* nhưng giữ nguyên mặc định cũ', () => {
  const s1 = BUNDLED.sentences.find((s) => s.id === 's1');
  const s2 = BUNDLED.sentences.find((s) => s.id === 's2');
  const csNew = {
    id: 'cs999',
    level: 1,
    topic: 'Chào hỏi',
    tokens: [{ text: 'Chào', tag: 'V' }, { text: 'bạn', tag: 'O' }],
    accepted: [[0, 1]],
    translation: 'Hello friend.',
    reviewed: true,
    showInBuilder: true,
  };
  const csHidden = { ...csNew, id: 'cs998', showInBuilder: undefined };
  assert.equal(isSentenceInBuilder(s1), true);
  assert.equal(isSentenceInBuilder({ ...s1, showInBuilder: false }), false);
  assert.equal(isSentenceInBuilder(csHidden), false);
  assert.equal(isSentenceInBuilder(csNew), true);

  setContentSource({
    ...BUNDLED,
    sentences: [
      { ...s1, showInBuilder: false },
      s2,
      ...BUNDLED.sentences.filter((s) => s.id !== 's1' && s.id !== 's2'),
      csHidden,
      csNew,
    ],
  });
  const builderIds = new Set(getSentenceItems().map((s) => s.id));
  assert.equal(builderIds.has('s1'), false, 'câu s* tắt cờ phải bị ẩn');
  assert.equal(builderIds.has('s2'), true, 'câu s* không có cờ giữ nguyên hiện');
  assert.equal(builderIds.has('cs998'), false, 'câu cs* không có cờ giữ nguyên ẩn');
  assert.equal(builderIds.has('cs999'), true, 'câu cs* bật cờ phải hiện ở Ghép câu');
  assert.ok(getCourseSentences().some((s) => s.id === 'cs999'), 'vẫn thuộc tập câu khóa học');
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

test('withPublished gỡ mục gốc trong deprecatedIds, appPageBaseHash ổn định không phụ thuộc thứ tự khóa', () => {
  const base = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }];
  assert.deepEqual(withPublished(base, undefined, ['a']), [{ id: 'b', v: 2 }]);
  assert.deepEqual(withPublished(base, [{ id: 'c', v: 3 }], ['b']), [{ id: 'a', v: 1 }, { id: 'c', v: 3 }]);
  assert.equal(withPublished(base, undefined, undefined), base);

  const h1 = appPageBaseHash({ vi: { a: '1', b: '2' }, en: { x: '3', y: '4' } });
  const h2 = appPageBaseHash({ en: { y: '4', x: '3' }, vi: { b: '2', a: '1' } });
  const h3 = appPageBaseHash({ vi: { a: '1', b: '2!' }, en: { x: '3', y: '4' } });
  assert.match(h1, /^[a-f0-9]{16}$/);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test('localizeText dùng mục phương ngữ đã phát hành, mục thêm mới, mục ngừng dùng và tham số entries', () => {
  assert.equal(localizeText('quả dứa', 'south'), 'trái thơm');
  const d3 = DIALECT_DICTIONARY.find((e) => e.id === 'd3');
  setContentSource({
    ...BUNDLED,
    dialectEntries: [
      { ...d3, south: 'khóm', reviewed: true },
      { id: 'de-1', north: 'tàu bay', central: 'máy bay', south: 'phi cơ', meaning: 'Máy bay', reviewed: true },
    ],
  });
  assert.equal(localizeText('quả dứa và tàu bay', 'south'), 'trái khóm và phi cơ');

  setContentSource({
    ...BUNDLED,
    deprecatedLearnerIds: { dialectEntries: ['d3'] },
  });
  assert.equal(localizeText('quả dứa', 'south'), 'trái dứa');

  // Truyền entries tường minh không làm hỏng cache mặc định và xử lý danh sách rỗng an toàn
  assert.equal(localizeText('quả dứa', 'south', []), 'quả dứa');
  assert.equal(localizeText('quả dứa', 'south'), 'trái dứa');

  setContentSource(BUNDLED);
  assert.equal(localizeText('quả dứa', 'south'), 'trái thơm');
});

test('diligenceDigest và verifiedXpDigest giữ nguyên băm mặc định và đổi theo xưng hô/phương ngữ đã phát hành', async () => {
  const refs = [{ type: 'pronoun', pair: 'h10' }, { type: 'dialect', entry: 'd3', region: 'south' }, { type: 'meaning', word: 'w32', dir: 'en-vi' }];
  const baseDil = await diligenceDigest(refs, 'south', { words: BUNDLED.words, sentences: BUNDLED.sentences });
  const bundledDil = await diligenceDigest(refs, 'south', BUNDLED);
  assert.equal(bundledDil, baseDil);

  const h10 = HONORIFIC_PAIRS_20.find((p) => p.id === 'h10');
  const d3 = DIALECT_DICTIONARY.find((e) => e.id === 'd3');
  const withHonorific = { ...BUNDLED, honorificPairs: [{ ...h10, speaker: 'mình', reviewed: true }] };
  const withDialect = { ...BUNDLED, dialectEntries: [{ ...d3, south: 'khóm', reviewed: true }] };
  const withDeprecated = { ...BUNDLED, deprecatedLearnerIds: { honorificPairs: ['h10'] } };

  assert.notEqual(await diligenceDigest(refs, 'south', withHonorific), baseDil);
  assert.notEqual(await diligenceDigest(refs, 'south', withDialect), baseDil);
  // Bài đang trỏ tới cặp bị ngừng dùng vẫn lấy bản đóng gói nên đề không đổi.
  assert.equal(await diligenceDigest(refs, 'south', withDeprecated), baseDil);

  const baseXp = await verifiedXpDigest(refs, 'south', BUNDLED);
  assert.notEqual(await verifiedXpDigest(refs, 'south', withHonorific), baseXp);
  assert.notEqual(await verifiedXpDigest(refs, 'south', withDialect), baseXp);
  // Bài đang trỏ tới cặp bị ngừng dùng vẫn lấy bản đóng gói nên đề không đổi.
  assert.equal(await verifiedXpDigest(refs, 'south', withDeprecated), baseXp);
});

test('duyệt cặp xưng hô mà không sửa thì mã băm đề giữ nguyên; ngừng dùng thì bài vẫn lấy bản đóng gói', async () => {
  const { HONORIFIC_PAIRS_20, diligenceDigest, verifiedXpDigest, lessonHonorificPair, BUNDLED } = await import('../dist/index.js');
  const h10 = HONORIFIC_PAIRS_20.find((p) => p.id === 'h10');
  const refs = [{ type: 'pronoun', pair: 'h10' }];
  const approved = { ...BUNDLED, honorificPairs: [{ ...h10, reviewed: true }] };
  assert.equal(await diligenceDigest(refs, 'north', approved), await diligenceDigest(refs, 'north', BUNDLED));
  assert.equal(await verifiedXpDigest(refs, 'north', approved), await verifiedXpDigest(refs, 'north', BUNDLED));
  assert.equal(lessonHonorificPair([], 'h10'), h10);
});

