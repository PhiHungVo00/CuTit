import { join } from 'node:path';
import { findEmojiIcons } from '@vietlearning/ui/testing';
import { describe, expect, it } from 'vitest';

describe('không dùng emoji làm icon điều hướng/nút (Task 12)', () => {
  it('mã nguồn màn hình không còn ký tự emoji (dùng Icon/CuTit của @vietlearning/ui)', () => {
    expect(findEmojiIcons(join(__dirname))).toEqual([]);
  });
});
