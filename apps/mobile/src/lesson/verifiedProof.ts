/**
 * Lượt chấm XP xác thực của một phiên bài học hoặc kiểm tra vượt (khớp
 * `apps/mfe-path/src/session/startVerifiedXp.ts` và `startDiligence.ts`).
 * Chỉ mở cho tài khoản đã bật chia sẻ; máy chủ tự chấm từ đáp án lần đầu, app không gửi điểm.
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { request } from '@vietlearning/api-client';
import { diligenceAccount } from '@vietlearning/api-client/diligence';
import { verifiedXpAccount } from '@vietlearning/api-client/verifiedXp';
import { DiligenceResult as ToneResult } from '@vietlearning/contracts/api/diligence';
import { isDiligenceQuestion } from '../../../../packages/content/src/course/diligence';
import { verifiedXpDigest } from '../../../../packages/content/src/course/verifiedXp';
import { getContentSource } from '../../../../packages/content/src/source';
import type { Dialect } from '../audio/playSample';
import { session } from '../auth/session';
import { getDeviceSettings, subscribeDeviceSettingsChanges } from '../more/deviceSettings';
import type { PcmResult } from '../record/usePcmRecorder';
import type { ExerciseRef } from './contentData';

export type VerifiedAnswer = string | number[] | string[] | null | undefined;
export type Ranked = { kind: 'lesson' | 'test'; target: string };
/** Lượt đã mở của bài dở. `owner`: đổi tài khoản trên máy thì không dùng lại lượt của người trước. */
export type ProofRun = { run: string; at: number; revision: string; owner: string };

type SubmitAnswer = string | number[] | { story: string[] } | null;
type SpeechSlot = { run: string; slot: number };

/** Gateway giữ lượt chưa nộp 30 ngày; chừa một ngày cho an toàn. */
const RUN_REUSE_MS = 29 * 24 * 3_600_000;
/** Trần tệp của `/v1/diligence/tone`. */
const MAX_TONE_BYTES = 100_000;
const WAIT_TONE_MS = 1800;

const hashText = (canonical: string) => bytesToHex(sha256(utf8ToBytes(canonical)));
const speechAllowed = () => getDeviceSettings().voiceConsent === true;
const isGraded = (ref: ExerciseRef) => ref.type !== 'teach' && ref.type !== 'trace' && ref.type !== 'traceLetter';
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
const isIndexes = (a: VerifiedAnswer): a is number[] =>
  Array.isArray(a) && (a as unknown[]).every(x => typeof x === 'number');

/** Đáp án lần đầu của các câu chấm được, đúng thứ tự đề; câu bỏ qua, nói và thanh là null. */
export function submitAnswers(refs: readonly ExerciseRef[], first: readonly VerifiedAnswer[]): SubmitAnswer[] {
  return refs.flatMap<SubmitAnswer>((ref, i) => {
    if (!isGraded(ref)) return [];
    const a = first[i];
    if (ref.type === 'story') {
      return [Array.isArray(a) && (a as unknown[]).every(x => typeof x === 'string') ? { story: a as string[] } : null];
    }
    return [typeof a === 'string' || isIndexes(a) ? a : null];
  });
}

/** Cùng chuỗi chuẩn với `diligenceDigest`, băm bằng JS vì Hermes không có `crypto.subtle`. */
export const objectiveDigest = (refs: readonly ExerciseRef[], dialect: Dialect, data = getContentSource()) =>
  verifiedXpDigest(refs.filter(isDiligenceQuestion), dialect, data, hashText);

async function openVerifiedXp(
  lesson: Ranked & { dialect: Dialect },
  refs: readonly ExerciseRef[],
  saved: ProofRun | undefined,
  onRun: (run: ProofRun) => void,
) {
  const data = getContentSource();
  const user = await session.info();
  if (user?.kind !== 'account') return null;
  const account = await verifiedXpAccount(user.userId);
  if (!account) return null;
  const state = await account.state();
  if (state?.mode !== 'on' || !state.revision || getContentSource() !== data) return null;
  const revision = state.revision;
  const contentHash = await verifiedXpDigest(refs, lesson.dialect, data, hashText);
  if (getContentSource() !== data) return null;

  const begin = { ...lesson, contentHash, revision };
  const age = saved ? Date.now() - saved.at : -1;
  const reusable = saved && saved.owner === user.userId && saved.revision === revision && age >= 0 && age < RUN_REUSE_MS;
  let reuse: { run: string } | null = null;
  if (reusable) {
    // Máy chủ xác nhận đúng lượt cũ; máy chủ chưa có đường này (404) thì dùng theo hạn đã lưu như web.
    reuse = await account.resume({ ...begin, run: saved.run }).catch((error: unknown) => {
      if (statusOf(error) === 404) return { run: saved.run };
      throw error;
    });
  }
  const open = async () => {
    const ticket = await account.start(begin);
    if (ticket) onRun({ run: ticket.run, at: Date.now(), revision, owner: user.userId });
    return ticket;
  };
  const ticket = reuse ?? (await open());
  if (!ticket) return null;

  const graded = refs.filter(isGraded);
  const toneSlots = new Set<number>();
  const pending = new Set<Promise<unknown>>();
  return {
    speak(slot: number): SpeechSlot | undefined {
      return speechAllowed() && graded[slot]?.type === 'speak' ? { run: ticket.run, slot } : undefined;
    },
    tone(slot: number, clip: Pick<PcmResult, 'path' | 'bytes'>) {
      if (!speechAllowed() || toneSlots.has(slot) || graded[slot]?.type !== 'tone' || clip.bytes > MAX_TONE_BYTES) return;
      toneSlots.add(slot);
      const revoked = new AbortController();
      const stop = subscribeDeviceSettingsChanges(() => { if (!speechAllowed()) revoked.abort(); });
      const body = new FormData();
      body.append('run', ticket.run);
      body.append('slot', String(slot));
      body.append('audio', { uri: `file://${clip.path}`, name: 'tone.wav', type: 'audio/wav' });
      const upload = request('/v1/diligence/tone', {
        schema: ToneResult, body, signal: revoked.signal,
        getToken: rejected => session.getAccountToken(user.userId, rejected),
      }).catch(() => undefined).finally(() => {
        stop();
        pending.delete(upload);
      });
      pending.add(upload);
    },
    async finish(first: readonly VerifiedAnswer[]) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.allSettled([...pending]),
        new Promise(resolve => { timer = setTimeout(resolve, WAIT_TONE_MS); }),
      ]);
      clearTimeout(timer);
      const answers = submitAnswers(refs, first);
      try {
        await account.finish({ ...ticket, answers });
      } catch (error) {
        // Lượt cũ đã hết hạn (409) hoặc bị dọn (404): nộp vào lượt mới, câu khách quan vẫn được tính.
        const status = statusOf(error);
        if (!reuse || (status !== 409 && status !== 404)) throw error;
        const fresh = await open();
        if (fresh) await account.finish({ ...fresh, answers });
      }
    },
  };
}

/** Chuỗi cùng bạn: chỉ câu có đáp án khách quan và chỉ khi trả lời đủ. */
async function openDiligence(target: string, dialect: Dialect, refs: readonly ExerciseRef[]) {
  const slots = refs.flatMap((ref, slot) => (isDiligenceQuestion(ref) ? [slot] : []));
  if (!slots.length) return null;
  const source = getContentSource();
  const account = await diligenceAccount();
  if (!account || !(await account.ready()).active) return null;
  const contentHash = await objectiveDigest(refs, dialect, source);
  if (getContentSource() !== source) return null;
  const ticket = await account.start({ target, dialect, contentHash });
  if (!ticket) return null;
  return async (first: readonly VerifiedAnswer[]) => {
    const answers = slots.map(i => first[i]);
    if (answers.every((a): a is string | number[] => typeof a === 'string' || isIndexes(a))) {
      await account.finish({ ...ticket, answers });
    }
  };
}

/**
 * Mở lượt ngay khi vào bài và nộp một lần khi xong. Lỗi mạng hoặc máy chủ tắt tính năng không ảnh hưởng bài học;
 * không lưu và không gửi bù, giống web.
 */
export function openLessonProof(options: {
  ranked: Ranked;
  dialect: Dialect;
  refs: readonly ExerciseRef[];
  saved?: ProofRun;
  onRun(run: ProofRun): void;
}) {
  const { ranked, dialect, refs, saved, onRun } = options;
  const xp = openVerifiedXp({ ...ranked, dialect }, refs, saved, onRun).catch(() => null);
  const streak = ranked.kind === 'lesson'
    ? openDiligence(ranked.target, dialect, refs).catch(() => null)
    : Promise.resolve(null);
  let active: Awaited<typeof xp> = null;
  void xp.then(value => { active = value; });
  let submitted: Promise<void> | undefined;
  return {
    speak: (slot: number) => active?.speak(slot),
    tone: (slot: number, clip: Pick<PcmResult, 'path' | 'bytes'>) => active?.tone(slot, clip),
    finish(first: readonly VerifiedAnswer[]) {
      const answers = [...first];
      return (submitted ??= Promise.allSettled([
        xp.then(value => value?.finish(answers)),
        streak.then(send => send?.(answers)),
      ]).then(() => undefined));
    },
  };
}

export type LessonProof = ReturnType<typeof openLessonProof>;
