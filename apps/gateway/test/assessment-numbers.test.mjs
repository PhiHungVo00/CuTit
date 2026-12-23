import test from 'node:test';
import assert from 'node:assert/strict';
import { AssessResponseSchema } from '@vietlearning/contracts';
import { assessPronunciation } from '../dist/services/assessment/assess.js';
import {
  numberToWords,
  transcriptSyllables,
  isNumberWordVariant
} from '../dist/services/assessment/numbers.js';

const assess = (expectedText, transcript) =>
  assessPronunciation({ expectedText, transcript, pcm: null, sampleRate: 16000 });

test('A3 số: đọc số nguyên chuẩn miền Bắc 0..999.999.999', () => {
  assert.equal(numberToWords(0), 'không');
  assert.equal(numberToWords(2), 'hai');
  assert.equal(numberToWords(15), 'mười lăm');
  assert.equal(numberToWords(21), 'hai mươi mốt');
  assert.equal(numberToWords(24), 'hai mươi tư');
  assert.equal(numberToWords(105), 'một trăm linh năm');
  assert.equal(numberToWords(15000), 'mười lăm nghìn');
  assert.equal(numberToWords(200000), 'hai trăm nghìn');
  assert.equal(numberToWords(1000000), 'một triệu');
  assert.equal(numberToWords(1005), 'một nghìn không trăm linh năm');
  assert.equal(numberToWords(999999999), 'chín trăm chín mươi chín triệu chín trăm chín mươi chín nghìn chín trăm chín mươi chín');
});

test('A3 số: nhận nhóm 3 chữ số, số điện thoại, số dính chữ và thập phân để nguyên', () => {
  assert.deepEqual(transcriptSyllables('15.000'), [
    { syllable: 'mười', fromNumber: true },
    { syllable: 'lăm', fromNumber: true },
    { syllable: 'nghìn', fromNumber: true }
  ]);
  assert.deepEqual(transcriptSyllables('15,000'), transcriptSyllables('15.000'));
  assert.deepEqual(
    transcriptSyllables('0912345678').map((t) => t.syllable),
    ['không', 'chín', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám']
  );
  assert.deepEqual(
    transcriptSyllables('1234567890').map((t) => t.syllable),
    ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'không']
  );
  assert.deepEqual(transcriptSyllables('2kg B1 3.5'), [
    { syllable: '2kg', fromNumber: false },
    { syllable: 'b1', fromNumber: false },
    { syllable: '3', fromNumber: false },
    { syllable: '5', fromNumber: false }
  ]);
});

test('A3 số: mua 2 cân cam khớp mua hai cân cam, transcript giữ nguyên lời chép gốc', () => {
  const r = assess('mua hai cân cam', 'mua 2 cân cam');
  assert.equal(r.transcript, 'mua 2 cân cam');
  assert.deepEqual(r.words.map((w) => w.expected), ['mua', 'hai', 'cân', 'cam']);
  assert.deepEqual(r.words.map((w) => w.heard), ['mua', 'hai', 'cân', 'cam']);
  assert.deepEqual(r.words.map((w) => w.status), ['correct', 'correct', 'correct', 'correct']);
  assert.equal(r.score, 100);
  assert.ok(AssessResponseSchema.safeParse(r).success);
});

test('A3 số: 15 nghìn và 15.000 đồng với câu mẫu nghìn/ngàn, heard trả theo câu mẫu', () => {
  const plain = assess('Mười lăm nghìn', '15 nghìn');
  assert.equal(plain.score, 100);
  assert.deepEqual(plain.words.map((w) => w.status), ['correct', 'correct', 'correct']);

  const noVariantsOnPlain = assess('Mười lăm ngàn', '15 nghìn');
  assert.equal(noVariantsOnPlain.words[2].status, 'wrong');
  assert.equal(noVariantsOnPlain.words[2].heard, 'nghìn');
  assert.equal(noVariantsOnPlain.score, 67);

  for (const transcript of ['15.000 đồng', '15,000 đồng']) {
    const north = assess('Mười lăm nghìn đồng', transcript);
    assert.equal(north.transcript, transcript);
    assert.equal(north.score, 100);
    assert.deepEqual(north.words.map((w) => w.status), ['correct', 'correct', 'correct', 'correct']);

    const variant = assess('Mười lăm ngàn đồng', transcript);
    assert.equal(variant.transcript, transcript);
    assert.equal(variant.score, 100);
    assert.deepEqual(variant.words.map((w) => w.status), ['correct', 'correct', 'correct', 'correct']);
    assert.equal(variant.words[2].expected, 'ngàn');
    assert.equal(variant.words[2].heard, 'ngàn');
  }
});

test('A3 số: âm tiết sinh ra từ số được đồng nghĩa các cặp biến thể', () => {
  const accepted = [
    ['một trăm lẻ năm', '105'],
    ['một trăm hai mươi bốn', '124'],
    ['tư', '4'],
    ['mười nhăm', '15'],
    ['mười năm', '15'],
    ['lăm', '5'],
    ['hai mươi một', '21'],
    ['mốt', '1'],
    ['mươi', '10'],
    ['hai mười', '20']
  ];
  for (const [expectedText, transcript] of accepted) {
    const r = assess(expectedText, transcript);
    assert.equal(r.score, 100, `${expectedText} <- ${transcript}`);
    assert.ok(r.words.every((w) => w.status === 'correct'), `${expectedText} <- ${transcript}`);
    assert.deepEqual(
      r.words.map((w) => w.heard),
      r.words.map((w) => w.expected),
      `${expectedText} <- ${transcript}`
    );
    assert.equal(r.transcript, transcript);
  }
  assert.equal(isNumberWordVariant('nghìn', 'ngàn'), true);
  assert.equal(isNumberWordVariant('linh', 'lẻ'), true);
  assert.equal(isNumberWordVariant('bốn', 'tư'), true);
  assert.equal(isNumberWordVariant('lăm', 'nhăm'), true);
  assert.equal(isNumberWordVariant('lăm', 'năm'), true);
  assert.equal(isNumberWordVariant('mốt', 'một'), true);
  assert.equal(isNumberWordVariant('mười', 'mươi'), true);
  assert.equal(isNumberWordVariant('hai', 'ba'), false);
});

test('A3 số: âm tiết không sinh ra từ số không hưởng luật biến thể', () => {
  for (const [expectedText, transcript] of [
    ['ngàn', 'nghìn'],
    ['bốn', 'tư'],
    ['linh', 'lẻ'],
    ['lăm', 'năm'],
    ['nhăm', 'năm']
  ]) {
    const r = assess(expectedText, transcript);
    assert.equal(r.words[0].status, 'wrong', `${expectedText} <- ${transcript}`);
    assert.equal(r.score, 0);
    assert.equal(r.transcript, transcript);
  }
  // Luật cũ khác dấu thanh vẫn giữ nguyên (không thành correct).
  const tone1 = assess('mốt', 'một');
  assert.equal(tone1.words[0].status, 'tone');
  const tone2 = assess('mươi', 'mười');
  assert.equal(tone2.words[0].status, 'tone');
});

test('A3 số: nói sai số vẫn chấm sai', () => {
  const direct = assess('hai', '3');
  assert.equal(direct.transcript, '3');
  assert.deepEqual(direct.words.map((w) => w.status), ['wrong']);
  assert.equal(direct.score, 0);

  const sentence = assess('mua hai cân cam', 'mua 3 cân cam');
  assert.deepEqual(sentence.words.map((w) => w.status), ['correct', 'wrong', 'correct', 'correct']);
  assert.equal(sentence.score, 75);

  const thousands = assess('Mười lăm nghìn', '16.000');
  assert.equal(thousands.words[1].status, 'wrong');
  assert.equal(thousands.score, 67);
});

test('A3 số: câu mẫu có chữ số thì giữ so khớp như cũ, không đổi số trong lời chép', () => {
  const same = assess('Mua 2 cân cam', 'mua 2 cân cam');
  assert.equal(same.score, 100);
  assert.deepEqual(same.words.map((w) => w.status), ['correct', 'correct', 'correct', 'correct']);
  assert.equal(same.transcript, 'mua 2 cân cam');

  const wordInstead = assess('Mua 2 cân cam', 'mua hai cân cam');
  assert.equal(wordInstead.words[1].status, 'wrong');
  assert.equal(wordInstead.score, 75);

  const sentence = assess('Số 2', 'Số hai');
  assert.deepEqual(sentence.words.map((w) => w.status), ['correct', 'wrong']);
  assert.equal(sentence.score, 50);
});

test('A3 số: số điện thoại, số dài hơn 9 chữ số, thập phân và số dính chữ', () => {
  const phone = assess('không chín một hai ba bốn năm sáu bảy tám', '0912345678');
  assert.equal(phone.score, 100);
  assert.equal(phone.transcript, '0912345678');

  const phoneDots = assess('không chín một hai ba bốn năm sáu bảy tám', '0912.345.678');
  assert.equal(phoneDots.score, 100);
  assert.equal(phoneDots.transcript, '0912.345.678');

  const longer = assess('một hai ba bốn năm sáu bảy tám chín không', '1234567890');
  assert.equal(longer.score, 100);

  const leadingZero = assess('không năm', '05');
  assert.equal(leadingZero.score, 100);

  const decimal = assess('3 5', '3.5');
  assert.equal(decimal.score, 100);
  assert.equal(decimal.transcript, '3.5');

  const attached = assess('2kg b1 3 5kg', '2kg B1 3.5kg');
  assert.equal(attached.score, 100);
  assert.equal(attached.transcript, '2kg B1 3.5kg');
});
