import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAllSentences, getCourse, getDialogues, getSituations, isVietnameseSpeakable,
  localizeText, packDialect, speakableTexts, sentenceText, findSentence
} from '../dist/index.js';

test('lọc câu tiếng Anh và giữ tiếng Việt có dấu, từ không dấu và âm tiết nhập môn', () => {
  for (const text of ['Are you well?', 'My mother cooks rice.', "I'll take two pineapples (Southern speech).", 'Hello!']) {
    assert.equal(isVietnameseSpeakable(text), false, text);
  }
  for (const text of ['ma', 'am', 'bao xa', 'cà phê', 'cha\u0300o', 'Bạn học từ “please”.']) {
    assert.equal(isVietnameseSpeakable(text), true, text);
  }
  for (const dialect of ['north', 'central', 'south']) {
    const texts = new Set(speakableTexts('chung', dialect));
    for (const { translation } of getAllSentences()) {
      assert.equal(texts.has(translation), false, translation);
    }
  }
});

test('gói chung giữ phần mô tả tình huống để phát lại từ thẻ ôn tập', () => {
  const scenes = getSituations().map(({ scene }) => scene.normalize('NFC').trim());
  assert.ok(scenes.some((scene) => scene.includes('(nam, 22 tuổi)')));
  for (const dialect of ['north', 'central', 'south']) {
    const texts = new Set(speakableTexts('chung', dialect));
    for (const scene of scenes) assert.ok(texts.has(scene), scene);
  }
});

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

test('Gói unit gồm lời thoại bài tình huống đã duyệt, đủ ba miền, đúng chuỗi màn hình phát', () => {
  const reviewed = getDialogues().filter((dialogue) => dialogue.reviewed);
  assert.ok(reviewed.length >= 3);
  for (const dialect of ['north', 'central', 'south']) {
    for (const dialogue of reviewed) {
      const texts = new Set(speakableTexts(dialogue.unit, dialect));
      for (const node of dialogue.nodes) {
        assert.ok(texts.has(localizeText(node.cutit, dialect).normalize('NFC').trim()), node.cutit);
        for (const option of node.options) {
          assert.ok(texts.has(localizeText(option.text, dialect).normalize('NFC').trim()), option.text);
        }
      }
    }
  }
  const u0a = new Set(['north', 'central', 'south'].flatMap((dialect) => speakableTexts('u0a', dialect)));
  for (const dialogue of reviewed) {
    for (const node of dialogue.nodes) {
      assert.equal(u0a.has(node.cutit.normalize('NFC').trim()), false, node.cutit);
    }
  }
});

test('Gói "tones": các âm tiết của phòng tập thanh, không trùng', () => {
  const t = speakableTexts('tones', 'south');
  assert.ok(t.includes('má') && t.includes('mạ') && t.includes('bạn'));
  assert.equal(new Set(t).size, t.length);
});
