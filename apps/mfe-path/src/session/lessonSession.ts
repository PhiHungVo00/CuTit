/**
 * Phiên bài học (hàm thuần, kiểu reducer): hàng đợi câu, câu sai quay lại cuối phiên, tổng kết.
 * Không có tim/năng lượng: sai không bị chặn, chỉ được làm lại (tối đa MAX_RETRIES lần mỗi câu để phiên luôn kết thúc).
 * Độ chính xác (và XP) tính theo lần làm ĐẦU TIÊN của mỗi câu; câu bỏ qua (không nghe/nói được) không tính.
 *
 * “Không nghe được lúc này” (giống Duolingo: tắt các câu nghe còn lại của bài này): câu nghe bị bỏ qua
 * được để dành (`pending`), không tính sai nhưng bài cũng CHƯA xong. Vào lại thì `resumePending`
 * đưa đúng các câu đó ra làm nốt. Câu nói bỏ qua vẫn như cũ (không tính, không chặn bài) vì máy
 * chưa cho mic hay chưa chấm được giọng thì người học không tự sửa được.
 */
import type { ExerciseRef } from '@vietlearning/content';
import { refKey } from '@vietlearning/exercises';

export const MAX_RETRIES = 2;

export interface QueueEntry {
  ref: ExerciseRef;
  key: string;
  /** vị trí câu trong bài gốc (phân biệt ref trùng) */
  slot: number;
  /** lần làm thứ mấy (1 = lần đầu) */
  attempt: number;
}

export interface SessionState {
  queue: QueueEntry[];
  pos: number;
  /** slot => đúng ngay lần đầu? */
  firstTry: Record<number, boolean>;
  skipped: number[];
  /** slot câu nghe đã bỏ qua, còn phải làm nốt thì bài mới xong */
  pending: number[];
  /** đã bấm “Không nghe được lúc này”: các câu nghe còn lại trong lượt này cũng để dành */
  listenOff: boolean;
  done: boolean;
  /** số lần tối đa một câu sai được quay lại (bài kiểm tra vượt unit: 0) */
  maxRetries: number;
}

export function startSession(refs: readonly ExerciseRef[], maxRetries = MAX_RETRIES): SessionState {
  const queue = refs.map((ref, slot) => ({ ref, key: refKey(ref), slot, attempt: 1 }));
  return { queue, pos: 0, firstTry: {}, skipped: [], pending: [], listenOff: false, done: queue.length === 0, maxRetries };
}

export function current(s: SessionState): QueueEntry | undefined {
  return s.done ? undefined : s.queue[s.pos];
}

export function answer(s: SessionState, r: { key: string; correct: boolean; skipped: boolean; listen?: boolean }): SessionState {
  const cur = current(s);
  if (!cur || cur.key !== r.key) return s;
  const pos = s.pos + 1;
  if (cur.ref.type === 'teach') return { ...s, pos, done: pos >= s.queue.length };

  const firstTry = { ...s.firstTry };
  const skipped = [...s.skipped];
  const pending = [...s.pending];
  const queue = [...s.queue];
  let listenOff = s.listenOff;
  if (r.skipped && r.listen) {
    // Câu nghe: không tính sai, để dành làm nốt; lượt làm lại cuối bài thì chỉ là luyện thêm, bỏ qua luôn.
    if (cur.attempt === 1 && !(cur.slot in firstTry)) pending.push(cur.slot);
    listenOff = true;
  } else if (r.skipped) {
    if (cur.attempt === 1) skipped.push(cur.slot);
  } else {
    if (cur.attempt === 1) firstTry[cur.slot] = r.correct;
    if (!r.correct && cur.attempt <= s.maxRetries) queue.push({ ...cur, attempt: cur.attempt + 1 });
  }
  return { ...s, queue, pos, firstTry, skipped, pending, listenOff, done: pos >= queue.length };
}

/** Bài xong thật: hết câu và không còn câu nghe để dành. */
export function isComplete(s: SessionState): boolean {
  return s.done && s.pending.length === 0;
}

/** Vào lại bài còn câu nghe để dành: bật lại câu nghe, đưa đúng các câu đó ra làm (lần đầu, vẫn tính điểm). */
export function resumePending(s: SessionState): SessionState {
  if (!s.done || s.pending.length === 0) return s;
  const bySlot = new Map(s.queue.map((q) => [q.slot, q]));
  const again = s.pending.flatMap((slot) => {
    const q = bySlot.get(slot);
    return q ? [{ ref: q.ref, key: q.key, slot, attempt: 1 }] : [];
  });
  const queue = [...s.queue, ...again];
  return { ...s, queue, pending: [], listenOff: false, done: s.pos >= queue.length };
}

export function summarize(s: SessionState): { total: number; firstTryCorrect: number; accuracy: number; mistakes: string[]; skipped: number; pending: number } {
  const slots = Object.keys(s.firstTry).map(Number);
  const firstTryCorrect = slots.filter((k) => s.firstTry[k]).length;
  const mistakes = [...new Set(s.queue.filter((q) => s.firstTry[q.slot] === false).map((q) => q.key))];
  return { total: slots.length, firstTryCorrect, accuracy: slots.length ? firstTryCorrect / slots.length : 0, mistakes, skipped: s.skipped.length, pending: s.pending.length };
}
