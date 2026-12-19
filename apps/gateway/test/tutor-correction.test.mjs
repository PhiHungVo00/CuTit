import assert from 'node:assert/strict';
import test from 'node:test';
import { dropPronounSwap } from '../dist/services/chat/tutor.js';

const sua = (userText, corrected) =>
  dropPronounSwap({ correction: { original: userText, corrected, explanation: '' } }, { userText }).correction?.corrected;

test('bỏ lời sửa chỉ đổi "tôi" và "mình"', () => {
  assert.equal(sua('Tôi thích uống cà phê.', 'Mình thích uống cà phê.'), undefined);
  assert.equal(sua('Hôm nay mình ăn phở', 'Hôm nay tôi ăn phở.'), undefined);
});

test('giữ lời sửa có lỗi thật: dấu thanh, từ, dấu câu', () => {
  assert.equal(sua('Tôi thich phở', 'Mình thích phở'), 'Mình thích phở');
  assert.equal(sua('Tôi là đói', 'Tôi đói'), 'Tôi đói');
  assert.equal(sua('tôi ăn phở', 'Tôi ăn phở.'), 'Tôi ăn phở.');
});
