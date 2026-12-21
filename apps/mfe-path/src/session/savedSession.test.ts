import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLED, setContentSource, type ExerciseRef } from '@vietlearning/content';
import { startSession, answer } from './lessonSession';
import { fingerprint, loadSession, saveSession } from './savedSession';

const refs: ExerciseRef[] = [{ type: 'meaning', word: 'w1', dir: 'vi-en' }, { type: 'meaning', word: 'w2', dir: 'vi-en' }];

beforeEach(() => localStorage.clear());
afterEach(() => setContentSource(BUNDLED));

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

  it('quá 30 ngày hoặc dữ liệu hỏng thì bỏ', () => {
    saveHalf();
    expect(loadSession('bai:x', refs, Date.now() + 31 * 24 * 3600 * 1000)).toBeUndefined();
    localStorage.setItem('cutit:phien-do:v1:bai:y', '{hỏng');
    expect(loadSession('bai:y', refs)).toBeUndefined();
  });
});
