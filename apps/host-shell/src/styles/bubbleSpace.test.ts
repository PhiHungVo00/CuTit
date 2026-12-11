import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./global.css', import.meta.url), 'utf8');

// Giao diện mới: thanh tab dán đáy trong luồng (sticky), bong bóng Cu Tít đã thay bằng tab thứ 5 => không cần đệm đáy nữa.
describe('khoảng đệm đáy', () => {
  it('.shell-main không cộng đệm cho thanh tab (tab dán đáy, nằm trong luồng)', () => {
    const rule = /\.shell-main\s*\{[^}]*\}/.exec(css)![0];
    expect(rule).not.toMatch(/padding-bottom/);
  });
  it('.shell-main.focus không đệm thêm', () => {
    const rule = /\.shell-main\.focus\s*\{[^}]*\}/.exec(css)![0];
    expect(rule).not.toMatch(/bubble-space/);
  });
});
