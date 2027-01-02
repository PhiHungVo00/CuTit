/**
 * Bộ quản lý phiên bài học thuần (port nguyên logic từ
 * `apps/mfe-path/src/session/lessonSession.ts`): hàng đợi câu, câu sai quay lại
 * cuối phiên tối đa MAX_RETRIES lần, câu bỏ qua để dành (`pending`).
 */
import type { ExerciseResult } from './buildExercise';
import type { ExerciseRef } from './contentData';
import type { ProofRun, VerifiedAnswer } from './verifiedProof';

export const MAX_RETRIES = 2;

export type HoldKind = 'listen' | 'speak';

export interface QueueEntry {
  ref: ExerciseRef;
  key: string;
  slot: number;
  attempt: number;
}

export interface SessionState {
  queue: QueueEntry[];
  pos: number;
  /** Slot => đúng ngay lần đầu, hoặc điểm từng câu của truyện. Phiên đã lưu có thể dùng boolean cho truyện. */
  firstTry: Record<number, boolean | NonNullable<ExerciseResult['storyScore']>>;
  skipped: number[];
  pending: number[];
  off: HoldKind[];
  done: boolean;
  maxRetries: number;
  /** Chỉ có ở bài dở Capacitor đã kiểm nội dung/owner; giữ seed đề cũ, không phải proof XP. */
  legacySeedKey?: string;
  /** Các thanh thực sự đã sai trước nâng cấp và các lần làm tiếp. */
  legacyWeakTones?: string[];
  /** Đáp án lần đầu theo slot và lượt chấm đang mở: vào lại bài dở vẫn nộp đủ (xem `verifiedProof.ts`). */
  proofAnswers?: VerifiedAnswer[];
  proofRun?: ProofRun;
}

/** Seed chính xác do TestOutScreen Web cũ lưu: unitId-test-attempt. */
export function validLegacyTestSeed(unitId: string, value: unknown): value is string {
  const prefix = unitId + '-test-';
  return typeof value === 'string' && value.startsWith(prefix) && /^(0|[1-9][0-9]{0,8})$/.test(value.slice(prefix.length));
}

export function refKey(ref: ExerciseRef): string {
  switch (ref.type) {
    case 'meaning':
      return `${ref.type}:${ref.word}:${ref.dir}`;
    case 'listen':
      return `${ref.type}:${ref.word}`;
    case 'fill':
      return `${ref.type}:${ref.sentence}:${ref.blank}`;
    case 'build':
    case 'speak':
      return `${ref.type}:${ref.sentence}`;
    case 'tone':
      return `${ref.type}:${ref.tone}:${ref.word}`;
    case 'pronoun':
      return `${ref.type}:${ref.pair}`;
    case 'dialect':
      return `${ref.type}:${ref.entry}:${ref.region}`;
    case 'situation':
      return `${ref.type}:${ref.situation}`;
    case 'story':
      return `${ref.type}:${ref.story}`;
    case 'teach':
    case 'pickImage':
    case 'listenPick':
      return `${ref.type}:${ref.target.kind}:${ref.target.id}`;
    case 'assemble':
      return `${ref.type}:${ref.syllable}`;
    case 'trace':
      return `${ref.type}:${ref.glyph}`;
    case 'traceLetter':
      return `${ref.type}:${ref.letter}`;
  }
}

export function startSession(
  refs: readonly ExerciseRef[],
  maxRetries = MAX_RETRIES,
): SessionState {
  const queue = refs.map((ref, slot) => ({
    ref,
    key: refKey(ref),
    slot,
    attempt: 1,
  }));
  return {
    queue,
    pos: 0,
    firstTry: {},
    skipped: [],
    pending: [],
    off: [],
    done: queue.length === 0,
    maxRetries,
  };
}

export function currentEntry(s: SessionState): QueueEntry | undefined {
  return s.done ? undefined : s.queue[s.pos];
}

const isTraceRef = (ref: ExerciseRef | undefined) => ref?.type === 'trace' || ref?.type === 'traceLetter';

/** Thẻ dạy và thẻ tô chữ: không chấm điểm, không tính vào số câu. */
export const isCard = (ref: ExerciseRef) =>
  ref.type === 'teach' || isTraceRef(ref);

export function answerSession(
  s: SessionState,
  r: Pick<ExerciseResult, 'key' | 'correct' | 'skipped' | 'storyScore'> & {
    hold?: HoldKind;
  },
): SessionState {
  const cur = currentEntry(s);
  if (!cur || cur.key !== r.key) return s;
  const pos = s.pos + 1;
  // Bài vượt unit đếm theo số mục chấm điểm trong đề.
  const testOut = s.maxRetries === 0;
  if (isCard(cur.ref)) {
    const skipped =
      !testOut && isTraceRef(cur.ref) && r.skipped
        ? [...s.skipped, cur.slot]
        : s.skipped;
    return { ...s, pos, skipped, done: pos >= s.queue.length };
  }

  const firstTry = { ...s.firstTry };
  const skipped = [...s.skipped];
  const pending = [...s.pending];
  const queue = [...s.queue];
  let off = s.off;

  if (r.skipped && r.hold) {
    if (cur.attempt === 1 && !(cur.slot in firstTry)) {
      pending.push(cur.slot);
    }
    if (!off.includes(r.hold)) {
      off = [...off, r.hold];
    }
  } else if (r.skipped) {
    if (cur.attempt === 1) skipped.push(cur.slot);
  } else {
    const storyScore = cur.ref.type === 'story' ? r.storyScore : undefined;
    const passed = storyScore?.passed ?? r.correct;
    if (cur.attempt === 1) {
      firstTry[cur.slot] = testOut ? passed : storyScore ?? r.correct;
    }
    if (!passed && cur.attempt <= s.maxRetries) {
      queue.push({ ...cur, attempt: cur.attempt + 1 });
    }
  }
  return { ...s, queue, pos, firstTry, skipped, pending, off, done: pos >= queue.length };
}

export function isComplete(s: SessionState): boolean {
  return s.done && s.pending.length === 0;
}

export function resumePending(s: SessionState): SessionState {
  if (!s.done || s.pending.length === 0) return s;
  const bySlot = new Map(s.queue.map(q => [q.slot, q]));
  const again = s.pending.flatMap(slot => {
    const q = bySlot.get(slot);
    return q ? [{ ref: q.ref, key: q.key, slot, attempt: 1 }] : [];
  });
  const queue = [...s.queue, ...again];
  return { ...s, queue, pending: [], off: [], done: s.pos >= queue.length };
}

export const isSpeakRef = (ref: ExerciseRef) =>
  ref.type === 'speak' || ref.type === 'tone';

export function summarizeSession(s: SessionState) {
  let total = 0;
  let firstTryCorrect = 0;
  const mistakes = new Set<string>();
  for (const [slot, score] of Object.entries(s.firstTry)) {
    const ordinary = typeof score === 'boolean';
    const count = ordinary ? 1 : score.total;
    const right = ordinary ? Number(score) : score.correct;
    total += count;
    firstTryCorrect += right;
    if (right < count) mistakes.add(s.queue[Number(slot)]!.key);
  }
  // Bỏ qua hết thẻ tô thì bài chưa xong. Đã tô ít nhất một thẻ thì không tính các thẻ tô đã bỏ qua.
  const traced = s.queue.some(
    (entry, i) =>
      i < s.pos &&
      isTraceRef(entry.ref) &&
      !s.skipped.includes(entry.slot),
  );
  const skipped = traced
    ? s.skipped.filter(slot => !isTraceRef(s.queue[slot]?.ref)).length
    : s.skipped.length;
  const pendingSpeak = s.pending.filter(slot => {
    const type = s.queue.find(entry => entry.slot === slot)?.ref.type;
    return type === 'speak' || type === 'tone';
  }).length;
  return {
    total,
    firstTryCorrect,
    accuracy: total ? firstTryCorrect / total : 0,
    mistakes: [...mistakes],
    skipped,
    pending: s.pending.length,
    pendingSpeak,
  };
}
