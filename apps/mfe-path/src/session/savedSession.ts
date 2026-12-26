/**
 * Lưu phiên đang làm dở (bài học, bài kiểm tra vượt) vào máy để thoát ra — tải lại trang, đóng tab,
 * sang màn khác — rồi vào lại vẫn làm tiếp đúng câu đang dừng.
 * Chỉ dùng lại khi bộ câu y hệt lúc lưu, kể cả nội dung từ/câu mà bài trỏ tới
 * (nội dung cập nhật mà giữ nguyên mã thì cũng bắt đầu lại, tránh lệch câu và đáp án cũ).
 */
import { getContentSource, type ExerciseRef } from '@vietlearning/content';
import { refKey } from '@vietlearning/exercises';
import { learnerStore } from '@vietlearning/state';
import type { SessionState } from './lessonSession';
import type { VerifiedAnswer } from './startVerifiedXp';

import { SAVED_MAX_AGE_MS, SAVED_MEMORY_KEY, SAVED_PREFIX as PREFIX, dialectTag } from './savedPeek';

export { SAVED_MAX_AGE_MS };

export interface SavedSession {
  fp: string;
  seedKey: string;
  state: SessionState;
  answers: VerifiedAnswer[];
  /** lượt chấm XP xác thực đã mở trên Gateway (mã lượt + lúc mở), để vào lại thì dùng tiếp */
  proof?: { run: string; at: number; revision?: unknown };
  /** thanh đã đọc sai trong phiên (cho phần “Thanh cần luyện thêm” lúc tổng kết) */
  weakTones?: string[];
  at: number;
}

function digest(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Mọi mã (chuỗi) nằm trong một ref, kể cả lồng nhau (vd. thẻ dạy `target.id`). */
function idsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') out.add(value);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) idsOf(v, out);
  return out;
}

/** JSON không phụ thuộc thứ tự khóa (JSON.stringify tự bỏ khóa undefined). */
const stable = (value: unknown): string => JSON.stringify(value, (_, v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);

/**
 * Khóa từng câu, mã băm nội dung gốc và miền đang học. Mã băm chỉ phụ thuộc nội dung,
 * không phụ thuộc thứ tự khóa hay thứ tự mục trong kho. Đổi ngôn ngữ giao diện vẫn làm tiếp.
 */
export function fingerprint(refs: readonly ExerciseRef[], dialect = learnerStore.getState().preferences.dialect): string {
  const src = getContentSource();
  const lists: readonly (readonly { id: string }[])[] = [
    src.words, src.sentences, src.letters, src.rimes, src.syllables, src.media, src.situations, src.stories, src.dialogues,
    ...(src.honorificPairs ? [src.honorificPairs] : []),
    ...(src.dialectEntries ? [src.dialectEntries] : []),
  ];
  const dep = src.deprecatedLearnerIds;
  const extra = (dep?.honorificPairs?.length || dep?.dialectEntries?.length || (dialect !== 'north' && src.dialectEntries?.length))
    ? ':' + digest(stable([dialect !== 'north' ? src.dialectEntries ?? [] : [], dep?.honorificPairs ?? [], dep?.dialectEntries ?? []]))
    : '';
  return refs.map((ref) => {
    const ids = idsOf(ref);
    const body = lists.flatMap((list) => list.filter((x) => ids.has(x.id))
      .sort((a, b) => a.id < b.id ? -1 : 1).map((x) => stable(x))).join('');
    return refKey(ref) + ':' + digest(body);
  }).join('|') + extra + dialectTag(dialect);
}

/**
 * Máy chặn lưu hoặc hết chỗ: giữ phiên trong bộ nhớ để “làm nốt” ngay vẫn được (mất khi tải lại trang).
 * Đặt trên globalThis (khóa `SAVED_MEMORY_KEY`) để Host xóa được khi đăng xuất/xóa tài khoản mà không tải lại trang.
 */
const memory: Map<string, string> = ((globalThis as Record<string, unknown>)[SAVED_MEMORY_KEY] as Map<string, string> | undefined)
  ?? ((globalThis as Record<string, unknown>)[SAVED_MEMORY_KEY] = new Map<string, string>()) as Map<string, string>;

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
  // Bản trong bộ nhớ chỉ có khi lần ghi gần nhất lỗi, nên luôn mới hơn bản trong máy.
  let raw = memory.get(saveKey);
  if (!raw) {
    try {
      raw = storage()?.getItem(PREFIX + saveKey) ?? undefined;
    } catch {
      raw = undefined;
    }
  }
  if (!raw) return undefined;
  try {
    const saved = JSON.parse(raw) as SavedSession;
    if (saved.fp !== (fp ?? fingerprint(refs)) || typeof saved.seedKey !== 'string' || typeof saved.at !== 'number'
      || now - saved.at > SAVED_MAX_AGE_MS || !validState(saved.state, refs.length)) throw new Error('cũ');
    // ref lấy lại từ bài hiện tại (không tin ref trong máy), khóa phải khớp vị trí
    const queue = saved.state.queue.map((q) => ({ ...q, ref: refs[q.slot]! }));
    if (queue.some((q) => !q.ref || refKey(q.ref) !== q.key)) throw new Error('lệch');
    const off = Array.isArray(saved.state.off) ? saved.state.off.filter((k) => k === 'listen' || k === 'speak') : [];
    const proof = saved.proof && typeof saved.proof.run === 'string' && typeof saved.proof.at === 'number' ? saved.proof : undefined;
    const weakTones = Array.isArray(saved.weakTones) ? saved.weakTones.filter((x): x is string => typeof x === 'string') : [];
    return { ...saved, proof, weakTones, state: { ...saved.state, queue, off }, answers: Array.isArray(saved.answers) ? saved.answers : [] };
  } catch {
    clearSession(saveKey);
    return undefined;
  }
}

export function hasSession(saveKey: string, refs: readonly ExerciseRef[]): boolean {
  return loadSession(saveKey, refs) !== undefined;
}

export function saveSession(saveKey: string, saved: Omit<SavedSession, 'at'>, now = Date.now()) {
  const raw = JSON.stringify({ ...saved, at: now });
  try {
    const store = storage();
    if (!store) throw new Error('không có bộ lưu');
    store.setItem(PREFIX + saveKey, raw);
    memory.delete(saveKey);
  } catch {
    // máy hết chỗ hoặc chặn lưu: vẫn làm nốt được ngay, chỉ không còn sau khi tải lại trang
    memory.set(saveKey, raw);
    try {
      storage()?.removeItem(PREFIX + saveKey); // bỏ bản cũ hơn để tải lại trang không mở nhầm chỗ cũ
    } catch {
      // bỏ qua
    }
  }
}

export function clearSession(saveKey: string) {
  memory.delete(saveKey);
  try {
    storage()?.removeItem(PREFIX + saveKey);
  } catch {
    // bỏ qua
  }
}
