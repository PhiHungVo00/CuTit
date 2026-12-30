import { composeSyllable, TONE_GLYPHS } from '../src/lesson/composeSyllable';
import { findLetter, findSyllable, getCourse, rimeText, type ToneId } from '../src/lesson/contentData';

describe('dictation composition preview (web parity)', () => {
  it('matches NFC text for all actual assemble references in the RN course', () => {
    const seen = new Set<string>();
    const mismatches: string[] = [];
    for (const unit of getCourse().units) {
      for (const lesson of unit.lessons) {
        for (const ref of lesson.exercises) {
          if (ref.type !== 'assemble') continue;
          const syl = findSyllable(ref.syllable);
          if (!syl) {
            mismatches.push(`${ref.syllable}: missing`);
            continue;
          }
          const onset = syl.onset ? findLetter(syl.onset)?.glyph : '';
          const rime = rimeText(syl.rime);
          const composed = composeSyllable(onset, rime, syl.tone);
          if (composed !== syl.text.normalize('NFC')) {
            mismatches.push(`${syl.id}: ${onset}+${rime}+${syl.tone}: ${composed} ≠ ${syl.text}`);
          }
          seen.add(syl.id);
        }
      }
    }
    expect(mismatches).toEqual([]);
    expect(seen.size).toBeGreaterThan(100);
  });

  it.each<[string | undefined, string | undefined, ToneId | undefined, string]>([
    ['qu', 'a', 'hoi', 'quả'],
    ['qu', 'ôc', 'sac', 'quốc'],
    ['gi', 'i', 'huyen', 'gì'],
    ['gi', 'iêng', 'sac', 'giếng'],
    ['kh', 'oe', 'hoi', 'khỏe'],
    ['h', 'uy', 'hoi', 'hủy'],
    ['x', 'oai', 'huyen', 'xoài'],
    ['t', 'oan', 'sac', 'toán'],
    ['ng', 'oăt', 'nang', 'ngoặt'],
    ['b', 'ươi', 'hoi', 'bưởi'],
    ['n', 'ươc', 'sac', 'nước'],
    ['đ', 'ia', 'nga', 'đĩa'],
    ['ch', 'uôi', 'sac', 'chuối'],
    ['c', 'ân', 'ngang', 'cân'],
    ['', 'ôc', 'sac', 'ốc'],
    ['', 'ươt', 'sac', 'ướt'],
    [undefined, undefined, undefined, ''],
    ['c', undefined, undefined, 'c'],
    [undefined, 'ân', 'sac', 'ấn'],
    ['c', 'ân', undefined, 'cân'],
    ['c', undefined, 'sac', 'c'],
    [undefined, undefined, 'sac', ''],
    ['', undefined, undefined, ''],
  ])('composes selected pieces (%j, %j, %j)', (onset, rime, tone, expected) => {
    expect(composeSyllable(onset, rime, tone)).toBe(expected.normalize('NFC'));
  });

  it('has the complete six Vietnamese tone marks, on a dotted-circle base', () => {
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
