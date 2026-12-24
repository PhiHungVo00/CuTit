import test from 'node:test';
import assert from 'node:assert/strict';
import { getCourse, packDialect, speakableTexts, sentenceText, findSentence } from '../dist/index.js';

test('gói chung chứa câu nghe thử, từ đọc ngoài bài và chỉ có văn bản NFC duy nhất', () => {
  for (const dialect of ['north', 'central', 'south']) {
    const texts = speakableTexts('chung', dialect);
    for (const text of ['Xin chào, mình là Bé Cu Tít. Hôm nay mình cùng học tiếng Việt nhé!', 'ma', 'mạ', 'dứa', 'thơm']) {
      assert.ok(texts.includes(text), text);
    }
    assert.deepEqual(texts, [...new Set(texts.map((text) => text.normalize('NFC').trim()))]);
  }
});

test('Nhập môn có gói âm thanh cho cả ba miền, gồm văn bản của các thẻ', () => {
  for (const dialect of ['north', 'central', 'south']) {
    assert.ok(speakableTexts('u0a', dialect).includes('bò'), dialect);
    assert.ok(speakableTexts('u0c', dialect).length > 0, dialect);
    assert.equal(packDialect(getCourse().units.find((unit) => unit.id === 'u0a'), dialect), dialect);
  }
  assert.equal(packDialect(getCourse().units.find((unit) => unit.id === 'u1'), 'south'), 'south');
});

test('Gói âm thanh u1: có từ và câu chuẩn, không trùng, đã NFC', () => {
  const north = speakableTexts('u1', 'north');
  assert.ok(north.includes('xin chào'));
  assert.ok(north.includes(sentenceText(findSentence('cs1'))));
  assert.equal(new Set(north).size, north.length);
  assert.ok(north.every((t) => t === t.normalize('NFC')));
  assert.deepEqual(speakableTexts('khong-co', 'north'), []);
});

test('Gói theo miền: câu có từ A7 đổi theo miền; từ luyện thanh giữ nguyên', () => {
  const allNorth = ['u1', 'u2', 'u3'].flatMap((u) => speakableTexts(u, 'north'));
  const allSouth = ['u1', 'u2', 'u3'].flatMap((u) => speakableTexts(u, 'south'));
  assert.ok(allNorth.some((t) => /dứa/.test(t)), 'khóa có câu chứa "dứa"');
  assert.ok(!allSouth.some((t) => t.includes('dứa')), 'gói miền Nam không còn "dứa"');
  assert.ok(allSouth.some((t) => /thơm/.test(t)));
});

test('Gói "tones": các âm tiết của phòng tập thanh, không trùng', () => {
  const t = speakableTexts('tones', 'south');
  assert.ok(t.includes('má') && t.includes('mạ') && t.includes('bạn'));
  assert.equal(new Set(t).size, t.length);
});
