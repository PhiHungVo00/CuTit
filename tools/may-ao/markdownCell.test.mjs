import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeCell } from './markdownCell.mjs';

test('Ô tổng kết giữ giá trị thường và ký tự phân cách cột', () => {
  assert.equal(escapeCell('Tiêu đề'), 'Tiêu đề');
  assert.equal(escapeCell(null), '');
  assert.equal(escapeCell(0), '0');
  assert.equal(escapeCell('a|b'), String.raw`a\|b`);
});

test('Ô tổng kết thoát dấu gạch chéo ngược trước dấu phân cách', () => {
  assert.equal(escapeCell(String.raw`a\|b`), String.raw`a\\\|b`);
  assert.equal(escapeCell(String.raw`a\\b`), String.raw`a\\\\b`);
  assert.equal(escapeCell('a\\'), 'a\\\\');
});

test('Ô tổng kết không để CRLF, LF hay CR tách hàng', () => {
  assert.equal(escapeCell('a\r\nb\nc\rd'), 'a b c d');
});
