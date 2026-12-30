import { describe, expect, it } from 'vitest';
import { BUNDLED, findLetter, getCourse, rimeText, setContentSource, type ToneId } from '@vietlearning/content';
import { composeSyllable, TONE_GLYPHS } from './composeSyllable';

describe('composeSyllable', () => {
  it('ghép đúng mọi item assemble có trong khóa học (target → text NFC)', () => {
    setContentSource(BUNDLED);
    const seen = new Set<string>();
    let count = 0;

    for (const unit of getCourse().units) {
      for (const lesson of unit.lessons) {
        for (const ref of lesson.exercises) {
          if (ref.type !== 'assemble') continue;
          const syllable = BUNDLED.syllables.find((s) => s.id === ref.syllable);
          expect(syllable, `Không tìm thấy ${ref.syllable}`).toBeTruthy();
          if (!syllable) continue;
          const onset = syllable.onset ? findLetter(syllable.onset)?.glyph : '';
          const rime = rimeText(syllable.rime);
          expect(composeSyllable(onset, rime, syllable.tone), `${syllable.id}: ${onset}+${rime}+${syllable.tone}`).toBe(
            syllable.text.normalize('NFC'),
          );
          seen.add(syllable.id);
          count++;
        }
      }
    }

    expect(count).toBeGreaterThan(0);
    expect(seen.size).toBeGreaterThan(100);
  });

  it('ghép đúng toàn bộ bảng syllables trong packages/content', () => {
    setContentSource(BUNDLED);
    for (const syllable of BUNDLED.syllables) {
      const onset = syllable.onset ? findLetter(syllable.onset)?.glyph : '';
      const rime = rimeText(syllable.rime);
      expect(composeSyllable(onset, rime, syllable.tone), `${syllable.id}: ${onset}+${rime}+${syllable.tone}`).toBe(
        syllable.text.normalize('NFC'),
      );
    }
  });

  it.each<[string | undefined, string | undefined, ToneId | undefined, string]>([
    // Các trường hợp đặt dấu khó
    ['qu', 'a', 'hoi', 'quả'],
    ['qu', 'a', 'huyen', 'quà'],
    ['qu', 'an', 'sac', 'quán'],
    ['qu', 'ôc', 'sac', 'quốc'],
    ['qu', 'y', 'sac', 'quý'],
    ['gi', 'i', 'huyen', 'gì'],
    ['g', 'i', 'huyen', 'gì'],
    ['gi', 'o', 'hoi', 'giỏ'],
    ['gi', 'a', 'huyen', 'già'],
    ['gi', 'iêng', 'sac', 'giếng'],
    ['h', 'oa', 'huyen', 'hòa'],
    ['kh', 'oe', 'hoi', 'khỏe'],
    ['h', 'uy', 'hoi', 'hủy'],
    ['x', 'oai', 'huyen', 'xoài'],
    ['t', 'oan', 'sac', 'toán'],
    ['ng', 'oăt', 'nang', 'ngoặt'],
    ['b', 'ươi', 'hoi', 'bưởi'],
    ['n', 'ươc', 'sac', 'nước'],
    ['đ', 'ia', 'nga', 'đĩa'],
    ['s', 'ưa', 'nga', 'sữa'],
    ['m', 'ui', 'nga', 'mũi'],
    ['g', 'ưi', 'hoi', 'gửi'],
    ['m', 'eo', 'huyen', 'mèo'],
    ['ch', 'uôi', 'sac', 'chuối'],
    ['c', 'ân', 'sac', 'cấn'],
    ['c', 'ân', 'ngang', 'cân'],
    ['', 'ôc', 'sac', 'ốc'],
    ['', 'ươt', 'sac', 'ướt'],
    ['', 'o', 'huyen', 'ò'],
    ['', 'êch', 'sac', 'ếch'],
    // Trạng thái chọn thiếu / chưa chọn
    [undefined, undefined, undefined, ''],
    ['c', undefined, undefined, 'c'],
    [undefined, 'ân', undefined, 'ân'],
    [undefined, 'ân', 'sac', 'ấn'],
    ['c', 'ân', undefined, 'cân'],
    ['c', undefined, 'sac', 'c'],
    [undefined, undefined, 'sac', ''],
    ['', undefined, undefined, ''],
  ])('(%j, %j, %j) → %j', (onset, rime, tone, expected) => {
    expect(composeSyllable(onset, rime, tone)).toBe(expected.normalize('NFC'));
  });

  it('cung cấp đầy đủ ký hiệu dấu trên vòng tròn chấm ◌ cho 6 thanh', () => {
    expect(TONE_GLYPHS).toEqual({
      ngang: '\u25CC',
      huyen: '\u25CC\u0300',
      sac: '\u25CC\u0301',
      hoi: '\u25CC\u0309',
      nga: '\u25CC\u0303',
      nang: '\u25CC\u0323',
    });
  });
});
