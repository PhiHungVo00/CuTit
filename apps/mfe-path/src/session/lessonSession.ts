/**
 * Phiên bài học (hàm thuần, kiểu reducer): hàng đợi câu, câu sai quay lại cuối phiên, tổng kết.
 * Không có tim/năng lượng: sai không bị chặn, chỉ được làm lại (tối đa MAX_RETRIES lần mỗi câu để phiên luôn kết thúc).
 * Độ chính xác (và XP) tính theo lần làm ĐẦU TIÊN của mỗi câu; câu bỏ qua (không nghe/nói được) không tính.
 *
 * “Không nghe được / Không nói được lúc này” (giống Duolingo: tắt các câu cùng loại còn lại của bài này):
 * câu bị bỏ qua được để dành (`pending`), không tính sai nhưng bài cũng CHƯA xong. Vào lại thì `resumePending`
 * đưa đúng các câu đó ra làm nốt. Câu bỏ qua không để dành (`skipped`: đã tắt loại bài đó trong Cài đặt,
 * hoặc máy chủ chưa chấm được giọng) thì như Duolingo: không hiện, không tính, không chặn bài.
 */
import type { ExerciseRef } from '@vietlearning/content';
import { refKey, type ExerciseResult } from '@vietlearning/exercises';

export const MAX_RETRIES = 2;

export interface QueueEntry {
  ref: ExerciseRef;
  key: string;
  /** vị trí câu trong bài gốc (phân biệt ref trùng) */
  slot: number;
  /** lần làm thứ mấy (1 = lần đầu) */
  attempt: number;
}

/** Loại câu có nút “không … được lúc này”. */
export type HoldKind = 'listen' | 'speak';

export interface SessionState {
  queue: QueueEntry[];
  pos: number;
  /** Slot => đúng ngay lần đầu, hoặc điểm từng câu của truyện. Phiên đã lưu có thể dùng boolean cho truyện. */
  firstTry: Record<number, boolean | NonNullable<ExerciseResult['storyScore']>>;
  skipped: number[];
  /** slot câu nghe/nói đã bỏ qua, còn phải làm nốt thì bài mới xong */
  pending: number[];
  /** đã bấm “Không … được lúc này”: các câu loại đó còn lại trong lượt này cũng để dành */
  off: HoldKind[];
  done: boolean;
  /** số lần tối đa một câu sai được quay lại (bài kiểm tra vượt unit: 0) */
  maxRetries: number;
}

export function startSession(refs: readonly ExerciseRef[], maxRetries = MAX_RETRIES): SessionState {
  const queue = refs.map((ref, slot) => ({ ref, key: refKey(ref), slot, attempt: 1 }));
  return { queue, pos: 0, firstTry: {}, skipped: [], pending: [], off: [], done: queue.length === 0, maxRetries };
}

export function current(s: SessionState): QueueEntry | undefined {
  return s.done ? undefined : s.queue[s.pos];
}

/** Thẻ dạy và thẻ tô chữ: không chấm điểm, không tính vào số câu. */
export const isCard = (ref: ExerciseRef) => ref.type === 'teach' || ref.type === 'trace';

export function answer(s: SessionState, r: Pick<ExerciseResult, 'key' | 'correct' | 'skipped' | 'storyScore'> & { hold?: HoldKind }): SessionState {
  const cur = current(s);
  if (!cur || cur.key !== r.key) return s;
  const pos = s.pos + 1;
  // Bài vượt unit đếm theo số mục chấm điểm trong đề.
  const testOut = s.maxRetries === 0;
  if (isCard(cur.ref)) {
    const skipped = !testOut && cur.ref.type === 'trace' && r.skipped ? [...s.skipped, cur.slot] : s.skipped;
    return { ...s, pos, skipped, done: pos >= s.queue.length };
  }

  const firstTry = { ...s.firstTry };
  const skipped = [...s.skipped];
  const pending = [...s.pending];
  const queue = [...s.queue];
  let off = s.off;
  if (r.skipped && r.hold) {
    // Không tính sai, để dành làm nốt; lượt làm lại cuối bài thì chỉ là luyện thêm, bỏ qua luôn.
    if (cur.attempt === 1 && !(cur.slot in firstTry)) pending.push(cur.slot);
    if (!off.includes(r.hold)) off = [...off, r.hold];
  } else if (r.skipped) {
    if (cur.attempt === 1) skipped.push(cur.slot);
  } else {
    const storyScore = cur.ref.type === 'story' ? r.storyScore : undefined;
    const passed = storyScore?.passed ?? r.correct;
    if (cur.attempt === 1) firstTry[cur.slot] = testOut ? passed : storyScore ?? r.correct;
    if (!passed && cur.attempt <= s.maxRetries) queue.push({ ...cur, attempt: cur.attempt + 1 });
  }
  return { ...s, queue, pos, firstTry, skipped, pending, off, done: pos >= queue.length };
}

/** Bài xong thật: hết câu và không còn câu nghe/nói để dành. */
export function isComplete(s: SessionState): boolean {
  return s.done && s.pending.length === 0;
}

/** Vào lại bài còn câu để dành: bật lại câu nghe/nói, đưa đúng các câu đó ra làm (lần đầu, vẫn tính điểm). */
export function resumePending(s: SessionState): SessionState {
  if (!s.done || s.pending.length === 0) return s;
  const bySlot = new Map(s.queue.map((q) => [q.slot, q]));
  const again = s.pending.flatMap((slot) => {
    const q = bySlot.get(slot);
    return q ? [{ ref: q.ref, key: q.key, slot, attempt: 1 }] : [];
  });
  const queue = [...s.queue, ...again];
  return { ...s, queue, pending: [], off: [], done: s.pos >= queue.length };
}

/** Câu nói/thanh điệu (cần micro); còn lại có nút bỏ qua là câu nghe. */
export const isSpeakRef = (ref: ExerciseRef) => ref.type === 'speak' || ref.type === 'tone';

export function summarize(s: SessionState): { total: number; firstTryCorrect: number; accuracy: number; mistakes: string[]; skipped: number; pending: number; pendingSpeak: number } {
  let total = 0;
  let firstTryCorrect = 0;
  const mistakes = new Set<string>();
  for (const [slot, score] of Object.entries(s.firstTry)) {
    const count = typeof score === 'boolean' ? 1 : score.total;
    const right = typeof score === 'boolean' ? Number(score) : score.correct;
    total += count;
    firstTryCorrect += right;
    if (right < count) mistakes.add(s.queue[Number(slot)]!.key);
  }
  const traced = s.queue.some((q, i) => i < s.pos && q.ref.type === 'trace' && !s.skipped.includes(q.slot));
  const skipped = traced ? s.skipped.filter((slot) => s.queue[slot]?.ref.type !== 'trace').length : s.skipped.length;
  return { total, firstTryCorrect, accuracy: total ? firstTryCorrect / total : 0, mistakes: [...mistakes], skipped, pending: s.pending.length,
    pendingSpeak: s.pending.filter((slot) => { const q = s.queue.find((e) => e.slot === slot); return q ? isSpeakRef(q.ref) : false; }).length };
}
