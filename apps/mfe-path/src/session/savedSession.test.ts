import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { BUNDLED, setContentSource, type ExerciseRef } from '@vietlearning/content';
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
  const saveHalf = () => {
    const state = answer(startSession(refs), { key: 'meaning:w1:vi-en', correct: true, skipped: false });
    saveSession('bai:x', { fp: fingerprint(refs), seedKey: 'x', state, answers: [] });
  };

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
});
