import test from 'node:test';
import assert from 'node:assert/strict';
import { getCourse, findLetter, findRime, findStory, localizeText } from '../dist/index.js';

// Đoạn đọc cuối chương vần chỉ được dùng phụ âm đầu và vần đã dạy (dấu thanh dạy hết từ chương u0b).
const VOWELS = new Set([...'aăâeêioôơuưy']);
const TONE_MARKS = /[\u0300\u0301\u0303\u0309\u0323]/g;
const stripTone = (w) => w.normalize('NFD').replace(TONE_MARKS, '').normalize('NFC');

/** Chữ và vần đã dạy tính đến hết từng chương, theo thứ tự khóa. */
function taughtByUnit() {
  const onsets = new Set(['']);
  const rimes = new Set();
  const out = new Map();
  for (const unit of getCourse().units) {
    for (const ref of unit.lessons.flatMap((l) => l.exercises)) {
      if (ref.type !== 'teach') continue;
      if (ref.target.kind === 'letter') {
        const { glyph } = findLetter(ref.target.id);
        (VOWELS.has(glyph) ? rimes : onsets).add(glyph);
      }
      if (ref.target.kind === 'rime') rimes.add(findRime(ref.target.id).text);
    }
    out.set(unit.id, { onsets: new Set(onsets), rimes: new Set(rimes) });
  }
  return out;
}

const readable = (word, { onsets, rimes }) => {
  const base = stripTone(word);
  return [...onsets].some((o) => base.startsWith(o) && rimes.has(base.slice(o.length)));
};

const words = (text) => text.toLocaleLowerCase('vi').normalize('NFC').match(/\p{L}+/gu) ?? [];

const readings = getCourse().units
  .filter((u) => u.group === 'intro')
  .flatMap((u) => u.lessons.flatMap((l) => l.exercises.filter((r) => r.type === 'story').map((r) => [u.id, findStory(r.story)])));

test('mỗi chương vần u0d–u0g có đúng một đoạn đọc, ngay trước bài Chính tả cuối chương', () => {
  assert.deepEqual(readings.map(([unit]) => unit), ['u0d', 'u0e', 'u0f', 'u0g']);
  for (const [unit, story] of readings) {
    assert.equal(story.unit, unit);
    const [doc, chinhTa] = getCourse().units.find((u) => u.id === unit).lessons.slice(-2);
    assert.deepEqual(doc.exercises, [{ type: 'story', story: story.id }]);
    assert.equal(chinhTa.title, 'Chính tả');
  }
});

test('đoạn đọc chỉ dùng chữ và vần đã học, ở cả ba miền', () => {
  const taught = taughtByUnit();
  for (const [unit, s] of readings) {
    const texts = [
      s.title,
      ...s.lines.flatMap((l) => [l.speaker, l.text]),
      ...s.questions.flatMap((q) => [q.q, q.answer, ...q.distractors]),
    ];
    for (const dialect of ['north', 'central', 'south']) {
      const unknown = texts.flatMap((t) => words(localizeText(t, dialect))).filter((w) => !readable(w, taught.get(unit)));
      assert.deepEqual([...new Set(unknown)], [], `${s.id}/${dialect}`);
    }
  }
});

test('bộ kiểm chặn được chữ chưa học', () => {
  const taught = taughtByUnit();
  assert.ok(readable('mèo', taught.get('u0d')));
  assert.ok(!readable('không', taught.get('u0d')), 'vần ông học ở chương sau');
  assert.ok(!readable('của', taught.get('u0d')), 'vần ua học ở chương sau');
  assert.ok(!readable('hoa', taught.get('u0f')), 'vần oa học ở chương sau');
  assert.ok(readable('hoa', taught.get('u0g')));
});
