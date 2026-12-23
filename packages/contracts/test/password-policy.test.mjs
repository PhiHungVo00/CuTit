import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD_MIN, passwordProblem } from '../dist/api/index.js';

test('passwordProblem kiểm tra độ dài trước các lý do khác', () => {
  assert.equal(passwordProblem('x'.repeat(PASSWORD_MIN - 1), 'tenkhac'), 'short');
});

test('passwordProblem phát hiện mật khẩu trùng tên sau khi chuẩn hóa', () => {
  assert.equal(passwordProblem('Mai_Thanh', 'mai.thanh'), 'username');
  assert.equal(passwordProblem('HOA\u0300NG.MAI', 'hoàng.mai'), 'username');
  assert.equal(passwordProblem('._._._._', '._.'), null);
});

test('passwordProblem phát hiện một code point lặp lại', () => {
  assert.equal(passwordProblem('😀😀😀😀', ''), 'repeated');
  assert.equal(passwordProblem('aAaAaAaA', ''), 'repeated');
});

test('passwordProblem phát hiện mật khẩu phổ biến và từ ngữ cảnh dài đủ', () => {
  assert.equal(passwordProblem('12345678', 'hung'), 'common');
  assert.equal(passwordProblem('HOCTIENGVIET', 'hung'), 'common');
});

test('passwordProblem chấp nhận mật khẩu đủ dài theo luật người học', () => {
  assert.equal(passwordProblem('hung2005', 'hung'), null);
  assert.equal(passwordProblem('becutit4821', 'hung'), null);
});
