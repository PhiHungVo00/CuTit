import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLED, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, setContentSource } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { drillFromKey, generateSession, type ChoiceDrill } from './generateDrills';

// Các khẳng định đề bài bên dưới dùng câu tiếng Việt
beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => setContentSource(BUNDLED));

describe('generateSession (M5)', () => {
  it('đủ 8 bài, có cả 5 dạng, không trùng nội dung, xác định theo seed', () => {
    const a = generateSession({ level: 2, seed: 42 });
    const b = generateSession({ level: 2, seed: 42 });
    expect(a).toHaveLength(8);
    expect(new Set(a.map((d) => d.type))).toEqual(new Set(['quiz', 'fill', 'listen', 'match', 'repeat']));
    expect(new Set(a.map((d) => d.key)).size).toBe(8);
    expect(a.map((d) => d.key)).toEqual(b.map((d) => d.key));
  });

  it('mọi bài trắc nghiệm qua 50 seed: đáp án nằm trong lựa chọn, lựa chọn không trùng, đúng số lượng theo trình độ', () => {
    for (let seed = 1; seed <= 50; seed++) {
      for (const level of [1, 3]) {
        for (const d of generateSession({ level, seed })) {
          if (d.type === 'match' || d.type === 'repeat') continue;
          const c = d as ChoiceDrill;
          expect(c.options).toContain(c.answer);
          expect(new Set(c.options).size).toBe(c.options.length);
          expect(c.options.length).toBe(level <= 1 ? 3 : 4);
        }
      }
    }
  });

  it('thích ứng: thẻ đến hạn ôn được đưa lên đầu phiên', () => {
    const s = generateSession({ level: 2, seed: 7, dueKeys: ['dialect:d13:south', 'honorific:h8'] });
    expect(s[0].key).toBe('dialect:d13:south');
    expect(s[1].key).toBe('honorific:h8');
    expect((s[0] as ChoiceDrill).answer).toBe('heo');
  });

  it('drillFromKey bỏ qua khóa không còn nội dung', () => {
    expect(drillFromKey('dialect:khong-co:south', 2, 1)).toBeNull();
    expect(drillFromKey('fill:missing:0', 2, 1)).toBeNull();
    expect(drillFromKey('fill:s1:99', 2, 1)).toBeNull();
  });

  it('bài ghép: 4 cặp Bắc–Nam khác nhau', () => {
    const m = generateSession({ level: 2, seed: 3 }).find((d) => d.type === 'match');
    expect(m && m.type === 'match' && m.pairs.every((p) => p.left !== p.right)).toBe(true);
  });

  it('tra lại thẻ đến hạn từ cặp mới và bỏ mục trùng chữ khi ghép miền', () => {
    const pair = { ...HONORIFIC_PAIRS_20[0], id: 'hp-1', speaker: 'xưng thử' };
    const dialectEntries = DIALECT_DICTIONARY.map((entry, i) => ({ ...entry, north: 'cùng từ', south: `từ ${i}` }));
    setContentSource({ ...BUNDLED, honorificPairs: [pair], dialectEntries });
    expect(drillFromKey('honorific:hp-1', 2, 1)).toMatchObject({ answer: 'xưng thử' });
    expect(drillFromKey(`dialect:${dialectEntries[0].id}:south`, 2, 1)).toMatchObject({ answer: 'từ 0' });
    expect(generateSession({ level: 2, seed: 3 }).some((drill) => drill.type === 'match')).toBe(false);
  });
});

describe('chất lượng câu hỏi phương ngữ', () => {
  it('không bao giờ hỏi miền có từ trùng miền Bắc', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (const d of generateSession({ level: 2, seed })) {
        if (d.key.startsWith('dialect:')) {
          const m = d.prompt.match(/gọi “(.+)” là gì/);
          expect(m && (d as ChoiceDrill).answer !== m[1]).toBe(true);
        }
      }
    }
  });

  it('giao diện tiếng Anh: đề bài tiếng Anh, từ cần học vẫn là tiếng Việt', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    const d = drillFromKey('dialect:d1:south', 2, 1) as ChoiceDrill;
    expect(d.prompt).toBe('What do Southern speakers call “ngô”?');
    expect(d.answer).toBe('bắp');
    expect(d.explanation).toMatch(/^Corn: North “ngô”/);
  });
});


describe('Khôi phục đúng thẻ đến hạn cho tất cả dạng bài (khớp RN)', () => {
  it('khôi phục nội dung và đáp án thật của mọi khóa đã tạo, ưu tiên đúng thứ tự thẻ đến hạn', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const original = generateSession({ level: 3, seed });
      for (const d of original) {
        seen.add(d.key.split(':')[0]);
        const restored = drillFromKey(d.key, 3, seed+100);
        expect(restored?.key, d.key).toBe(d.key);
        expect(restored?.type).toBe(d.type);
        if ('answer' in d && restored && 'answer' in restored) {
          expect(restored.answer).toBe(d.answer);
          expect(restored.options).toContain(d.answer);
          expect(new Set(restored.options).size).toBe(restored.options.length);
          expect(restored.options.length).toBeGreaterThanOrEqual(2);
        } else if ('pairs' in d && restored && 'pairs' in restored) {
          expect(restored.pairs).toHaveLength(d.pairs.length);
          expect(restored.pairs).toEqual(expect.arrayContaining(d.pairs));
        } else if ('text' in d && restored && 'text' in restored) {
          expect(restored.text).toBe(d.text);
        }
      }
      const dueKeys = original.map(d => d.key).reverse();
      expect(generateSession({level:3, seed:seed+100, dueKeys}).map(d => d.key)).toEqual(dueKeys);
    }
    expect(seen).toEqual(new Set(['dialect','honorific','fill','listen','match','repeat']));
  });

  it.each(['dialect:d1:bad', 'dialect:d1:north', 'dialect:d1:south:extra', 'honorific:h8:extra', 'fill:s1:01', 'fill:s1:-1', 'fill:s1:999', 'fill:missing:0', 'listen:tone:fake', 'listen:word:missing', 'match:d1-d1', 'match:missing-d1', 'repeat:missing', 'repeat:s1:extra', ''])('bỏ qua khóa sai %s', key => {
    expect(drillFromKey(key, 3, 11)).toBeNull();
  });

  it('ID chứa dấu gạch nối phải giải mã duy nhất và đúng toàn bộ cặp; không đoán khóa mơ hồ', () => {
    const base = DIALECT_DICTIONARY.filter(e => e.north !== e.south).slice(0,4);
    setContentSource({...BUNDLED, dialectEntries: base.map((e,i) => ({ ...e, id: ['de-a','de-b','aa','zz'][i] }))});
    const match = drillFromKey('match:de-a-de-b', 3, 11);
    expect(match).toMatchObject({ key:'match:de-a-de-b', type:'match', pairs:expect.arrayContaining(base.slice(0,2).map(e => ({left:e.north,right:e.south}))) });
    expect(drillFromKey('match:de-b-de-a', 3, 11)).toBeNull();
    setContentSource({...BUNDLED, dialectEntries:base.map((e,i) => ({...e,id:['a','b-c','a-b','c'][i]}))});
    expect(drillFromKey('match:a-b-c', 3, 11)).toBeNull();
  });

  it('khôi phục thẻ điền từ tại đúng chỉ số đã lưu, kể cả từ chủ ngữ hợp lệ', () => {
    expect(drillFromKey('fill:s1:0', 3, 7)).toMatchObject({key:'fill:s1:0',type:'fill',answer:'Tôi'});
    expect(drillFromKey('listen:tone:mã',3,7)).toMatchObject({key:'listen:tone:mã',type:'listen',answer:'mã',speak:'mã'});
  });
});
