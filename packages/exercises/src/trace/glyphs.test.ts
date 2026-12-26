import { describe, expect, it } from 'vitest';
import { TRACE_GLYPHS } from '@vietlearning/content';
import { TRACE_GLYPHS as CONTRACT_GLYPHS } from '@vietlearning/contracts/course';

describe('TRACE_GLYPHS', () => {
  it('content và contracts cùng một danh sách: 29 chữ + 5 dấu', () => {
    expect(TRACE_GLYPHS).toEqual(CONTRACT_GLYPHS);
    expect(new Set(TRACE_GLYPHS).size).toBe(34);
  });
});
