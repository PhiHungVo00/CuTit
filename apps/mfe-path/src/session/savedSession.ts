/**
 * Lưu phiên đang làm dở (bài học, bài kiểm tra vượt) vào máy để thoát ra — tải lại trang, đóng tab,
 * sang màn khác — rồi vào lại vẫn làm tiếp đúng câu đang dừng.
 * Chỉ dùng lại khi bộ câu y hệt lúc lưu, kể cả nội dung từ/câu mà bài trỏ tới
 * (nội dung cập nhật mà giữ nguyên mã thì cũng bắt đầu lại, tránh lệch câu và đáp án cũ).
 */
import type { ExerciseRef } from '@vietlearning/content';
import { buildItem, refKey } from '@vietlearning/exercises';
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

function digest(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Khóa từng câu + dấu của nội dung đã dựng (seed cố định), để biết nội dung có đổi không. */
export function fingerprint(refs: readonly ExerciseRef[]): string {
  return refs.map((ref) => {
    let body = '';
    try {
      body = JSON.stringify(buildItem(ref, 1));
    } catch {
      body = 'thiếu';
    }
    return refKey(ref) + ':' + digest(body);
  }).join('|');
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

export function loadSession(saveKey: string, refs: readonly ExerciseRef[], now = Date.now(), fp?: string): SavedSession | undefined {
  const store = storage();
  const raw = store?.getItem(PREFIX + saveKey);
  if (!raw) return undefined;
  try {
    const saved = JSON.parse(raw) as SavedSession;
    if (saved.fp !== (fp ?? fingerprint(refs)) || typeof saved.seedKey !== 'string' || typeof saved.at !== 'number'
      || now - saved.at > SAVED_MAX_AGE_MS || !validState(saved.state, refs.length)) throw new Error('cũ');
    // ref lấy lại từ bài hiện tại (không tin ref trong máy), khóa phải khớp vị trí
    const queue = saved.state.queue.map((q) => ({ ...q, ref: refs[q.slot]! }));
    if (queue.some((q) => !q.ref || refKey(q.ref) !== q.key)) throw new Error('lệch');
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
