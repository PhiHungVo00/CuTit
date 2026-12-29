import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { BUNDLED, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, setContentSource, type ExerciseRef } from '@vietlearning/content';
import { startSession, answer } from './lessonSession';
import { clearSession, fingerprint, loadSession, saveSession } from './savedSession';
import { peekSaved } from './savedPeek';

const refs: ExerciseRef[] = [{ type: 'meaning', word: 'w1', dir: 'vi-en' }, { type: 'meaning', word: 'w2', dir: 'vi-en' }];

beforeEach(() => localStorage.clear());
afterEach(() => {
  setContentSource(BUNDLED);
  vi.restoreAllMocks();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});

describe('phiên dở lưu trong máy', () => {
  const fromServer = (bundle: typeof BUNDLED): typeof BUNDLED => {
    const reverseKeys = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (value === null || typeof value !== 'object') return value;
      return Object.fromEntries(
        Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)]),
      );
    };

    const copy = reverseKeys(bundle) as typeof BUNDLED;
    const lists = ['words', 'sentences', 'letters', 'rimes', 'syllables', 'media', 'situations', 'stories', 'dialogues'] as const;
    for (const list of lists) copy[list]?.reverse();
    return copy;
  };

  const saveHalf = () => {
    const state = answer(startSession(refs), { key: 'meaning:w1:vi-en', correct: true, skipped: false });
    saveSession('bai:x', { fp: fingerprint(refs), seedKey: 'x', state, answers: [] });
  };

  it('nguồn đổi sang gói máy chủ cùng nội dung (khác thứ tự khóa và mục): vẫn đúng chỗ', () => {
    saveHalf();
    const server = fromServer(BUNDLED);
    expect(JSON.stringify(server.words.find((w) => w.id === 'w1')))
      .not.toBe(JSON.stringify(BUNDLED.words.find((w) => w.id === 'w1')));
    setContentSource(server);
    expect(loadSession('bai:x', refs)?.state.pos).toBe(1);
  });

  it('một ref trỏ hai từ: đảo thứ tự mục vẫn giữ dấu vân tay', () => {
    const refs2 = [{ type: 'meaning', word: 'w1', dir: 'vi-en', extra: 'w2' } as unknown as ExerciseRef];
    const before = fingerprint(refs2);
    setContentSource(fromServer(BUNDLED));
    expect(fingerprint(refs2)).toBe(before);
  });

  it('gói máy chủ có sửa một chữ trong từ: vẫn bắt đầu lại', () => {
    saveHalf();
    const changed = fromServer(BUNDLED);
    const word = changed.words.find((w) => w.id === 'w2')!;
    word.en = (word.en.startsWith('x') ? 'y' : 'x') + word.en.slice(1);
    setContentSource(changed);
    expect(loadSession('bai:x', refs)).toBeUndefined();
  });

  it('mở lại đúng chỗ khi bộ câu và nội dung giữ nguyên', () => {
    saveHalf();
    expect(loadSession('bai:x', refs)?.state.pos).toBe(1);
  });

  it('nội dung từ đổi mà giữ mã: bỏ phiên cũ, bắt đầu lại', () => {
    saveHalf();
    const changed = structuredClone(BUNDLED);
    changed.words.find((w) => w.id === 'w2')!.en = 'cảm ơn (đã sửa)';
    setContentSource(changed);
    expect(loadSession('bai:x', refs)).toBeUndefined();
    expect(localStorage.getItem('cutit:phien-do:v1:bai:x')).toBeNull();
  });

  it('đổi miền giữa bài: đáp án và lượt chấm theo miền khác nên bắt đầu lại, lộ trình cũng thôi báo đang dở', () => {
    learnerStore.getState().setPreferences({ dialect: 'north' });
    saveHalf();
    expect(peekSaved('bai:x', 'north')?.answered).toBe(1);
    expect(peekSaved('bai:x', 'south')).toBeUndefined();
    learnerStore.getState().setPreferences({ dialect: 'south' });
    expect(loadSession('bai:x', refs)).toBeUndefined();
    learnerStore.getState().setPreferences({ dialect: 'north' });
  });

  it('giữ thanh đã đọc sai và lần bật chia sẻ của lượt chấm khi vào lại', () => {
    const state = answer(startSession(refs), { key: 'meaning:w1:vi-en', correct: true, skipped: false });
    saveSession('bai:x', { fp: fingerprint(refs), seedKey: 'x', state, answers: [], weakTones: ['hoi', 1 as unknown as string], proof: { run: 'r', at: 1, revision: 'v2' } });
    const saved = loadSession('bai:x', refs);
    expect(saved?.weakTones).toEqual(['hoi']);
    expect(saved?.proof).toEqual({ run: 'r', at: 1, revision: 'v2' });
  });

  it('quá 30 ngày hoặc dữ liệu hỏng thì bỏ', () => {
    saveHalf();
    expect(loadSession('bai:x', refs, Date.now() + 31 * 24 * 3600 * 1000)).toBeUndefined();
    localStorage.setItem('cutit:phien-do:v1:bai:y', '{hỏng');
    expect(loadSession('bai:y', refs)).toBeUndefined();
  });

  it('đổi ngôn ngữ giao diện giữa bài vẫn làm tiếp', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    saveHalf();
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    expect(loadSession('bai:x', refs)?.state.pos).toBe(1);
  });

  it('máy chặn lưu: vẫn giữ phiên trong bộ nhớ để làm nốt ngay; xóa thì mất', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('đầy'); });
    saveHalf();
    expect(localStorage.getItem('cutit:phien-do:v1:bai:x')).toBeNull();
    expect(loadSession('bai:x', refs)?.state.pos).toBe(1);
    clearSession('bai:x');
    expect(loadSession('bai:x', refs)).toBeUndefined();
  });

  it('ghi được một lần rồi ghi lỗi: mở lại theo bản mới nhất trong bộ nhớ, bỏ bản cũ trong máy', () => {
    saveHalf();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('đầy'); });
    let state = answer(startSession(refs), { key: 'meaning:w1:vi-en', correct: true, skipped: false });
    state = answer(state, { key: 'meaning:w2:vi-en', correct: false, skipped: false });
    saveSession('bai:x', { fp: fingerprint(refs), seedKey: 'x', state, answers: [] });
    expect(loadSession('bai:x', refs)?.state.pos).toBe(2);
    expect(localStorage.getItem('cutit:phien-do:v1:bai:x')).toBeNull();
    setItem.mockRestore();
    clearSession('bai:x');
  });

  it('cặp xưng hô hoặc mục phương ngữ đã phát hành đổi/ngừng dùng thì bỏ phiên dở', () => {
    const pRefs: ExerciseRef[] = [{ type: 'pronoun', pair: 'h10' }];
    const dRefs: ExerciseRef[] = [{ type: 'dialect', entry: 'd3', region: 'south' }];
    const h10 = HONORIFIC_PAIRS_20.find((p) => p.id === 'h10')!;
    const d3 = DIALECT_DICTIONARY.find((e) => e.id === 'd3')!;

    saveSession('bai:p', { fp: fingerprint(pRefs), seedKey: 'p', state: startSession(pRefs), answers: [] });
    setContentSource({ ...BUNDLED, honorificPairs: [{ ...h10, speaker: 'mình' }] });
    expect(loadSession('bai:p', pRefs)).toBeUndefined();

    saveSession('bai:p2', { fp: fingerprint(pRefs), seedKey: 'p2', state: startSession(pRefs), answers: [] });
    setContentSource({ ...BUNDLED, deprecatedLearnerIds: { honorificPairs: ['h10'] } });
    expect(loadSession('bai:p2', pRefs)).toBeUndefined();

    learnerStore.getState().setPreferences({ dialect: 'south' });
    saveSession('bai:d', { fp: fingerprint(dRefs), seedKey: 'd', state: startSession(dRefs), answers: [] });
    setContentSource({ ...BUNDLED, dialectEntries: [{ ...d3, south: 'khóm', reviewed: true }] });
    expect(loadSession('bai:d', dRefs)).toBeUndefined();
    learnerStore.getState().setPreferences({ dialect: 'north' });
  });
});
