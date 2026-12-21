/**
 * Lưu phiên đang làm dở (bài học, bài kiểm tra vượt) vào máy để thoát ra — tải lại trang, đóng tab,
 * sang màn khác — rồi vào lại vẫn làm tiếp đúng câu đang dừng.
 * Chỉ dùng lại khi bộ câu y hệt lúc lưu (nội dung cập nhật thì bắt đầu lại, tránh lệch câu).
 */
import type { ExerciseRef } from '@vietlearning/content';
import { refKey } from '@vietlearning/exercises';
import type { SessionState } from './lessonSession';
import type { VerifiedAnswer } from './startVerifiedXp';

const PREFIX = 'cutit:phien-do:v1:';
/** Phiên dở quá lâu thì bỏ, tránh mở lại một bài đã quên. */
export const SAVED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface SavedSession {
  fp: string;
  seedKey: string;
  state: SessionState;
  answers: VerifiedAnswer[];
  at: number;
}

export function fingerprint(refs: readonly ExerciseRef[]): string {
  return refs.map((ref) => refKey(ref)).join('|');
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function validState(s: unknown, length: number): s is SessionState {
  if (!s || typeof s !== 'object') return false;
  const v = s as SessionState;
  return Array.isArray(v.queue) && v.queue.length >= length && typeof v.pos === 'number' && v.pos >= 0 && v.pos <= v.queue.length
    && Array.isArray(v.skipped) && Array.isArray(v.pending) && typeof v.done === 'boolean' && typeof v.maxRetries === 'number'
    && !!v.firstTry && typeof v.firstTry === 'object'
    && v.queue.every((q) => q && typeof q.key === 'string' && typeof q.slot === 'number' && q.slot >= 0 && q.slot < length && typeof q.attempt === 'number');
}

export function loadSession(saveKey: string, refs: readonly ExerciseRef[], now = Date.now()): SavedSession | undefined {
  const store = storage();
  const raw = store?.getItem(PREFIX + saveKey);
  if (!raw) return undefined;
  try {
    const saved = JSON.parse(raw) as SavedSession;
    if (saved.fp !== fingerprint(refs) || typeof saved.seedKey !== 'string' || typeof saved.at !== 'number'
      || now - saved.at > SAVED_MAX_AGE_MS || !validState(saved.state, refs.length)) throw new Error('cũ');
    // ref lấy lại từ bài hiện tại (không tin ref trong máy), khóa phải khớp vị trí
    const queue = saved.state.queue.map((q) => ({ ...q, ref: refs[q.slot]! }));
    if (queue.some((q) => refKey(q.ref) !== q.key)) throw new Error('lệch');
    return { ...saved, state: { ...saved.state, queue, listenOff: Boolean(saved.state.listenOff) }, answers: Array.isArray(saved.answers) ? saved.answers : [] };
  } catch {
    store?.removeItem(PREFIX + saveKey);
    return undefined;
  }
}

export function hasSession(saveKey: string, refs: readonly ExerciseRef[]): boolean {
  return loadSession(saveKey, refs) !== undefined;
}

export function saveSession(saveKey: string, saved: Omit<SavedSession, 'at'>, now = Date.now()) {
  try {
    storage()?.setItem(PREFIX + saveKey, JSON.stringify({ ...saved, at: now }));
  } catch {
    // máy hết chỗ hoặc chặn lưu: vẫn học được, chỉ không làm tiếp được sau khi thoát
  }
}

export function clearSession(saveKey: string) {
  try {
    storage()?.removeItem(PREFIX + saveKey);
  } catch {
    // bỏ qua
  }
}
