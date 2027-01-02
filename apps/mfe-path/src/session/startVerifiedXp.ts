import { beginDiligence } from './startDiligence';
import { getContentSource, verifiedXpDigest, type Dialect, type ExerciseRef } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { verifiedXpAccount } from '@vietlearning/api-client/verifiedXp';

type Answer = string | number[] | { story: string[] } | null;
export type VerifiedAnswer = string | number[] | string[] | undefined;
type Ranked = { kind: 'lesson' | 'test'; target: string };
const speechAllowed = () => learnerStore.getState().consents.voice === true;

/**
 * Gateway giữ lượt chưa nộp 30 ngày (bằng phiên dở trên máy), kể cả điểm câu nói đã chấm: vào lại bài dở thì dùng
 * tiếp lượt cũ, chừa một ngày cho an toàn. Gateway cũ (giữ 30 phút) trả 409 khi nộp lượt quá hạn: mở lượt mới rồi nộp lại.
 */
const RUN_REUSE_MS = 29 * 24 * 3_600_000;
/** `revision`: lần bật chia sẻ lúc mở lượt; tắt rồi bật lại thì Gateway bỏ các lượt cũ nên không dùng lại. */
export type ProofRun = { run: string; at: number; revision?: unknown };

export async function openVerifiedXp(
  lesson: { kind: 'lesson' | 'test'; target: string; dialect: Dialect }, refs: readonly ExerciseRef[],
  resume?: ProofRun, onRun?: (run: ProofRun) => void
) {
  const data = getContentSource();
  const account = await verifiedXpAccount();
  if (!account) return null;
  const state = await account.state();
  if (state?.mode !== 'on' || !state.revision || getContentSource() !== data) return null;
  const revision = state.revision;
  const contentHash = await verifiedXpDigest(refs, lesson.dialect, data);
  if (getContentSource() !== data) return null;
  // Vào lại bài dở: dùng tiếp lượt đã mở (điểm câu nói đã chấm nằm trong lượt đó), không mở lượt mới.
  const young = resume && Date.now() - resume.at >= 0 && Date.now() - resume.at < RUN_REUSE_MS;
  const reuse = resume && young && resume.revision === revision ? { run: resume.run } : null;
  const open = () => account.start({ ...lesson, contentHash, revision });
  const ticket = reuse ?? await open();
  if (!ticket) return null;
  if (!reuse) onRun?.({ run: ticket.run, at: Date.now(), revision });
  const toneSlots = new Set<number>();
  const pending = new Set<Promise<unknown>>();
  const graded = refs.filter(x => x.type !== 'teach' && x.type !== 'trace' && x.type !== 'traceLetter');
  return {
    getSpeak(slot: number) {
      return speechAllowed() && graded[slot]?.type === 'speak' ? { run: ticket.run, slot } : undefined;
    },
    tone(slot: number, wav: ArrayBuffer) {
      if (!speechAllowed() || toneSlots.has(slot) || graded[slot]?.type !== 'tone') { new Uint8Array(wav).fill(0); return; }
      toneSlots.add(slot);
      const controller = new AbortController();
      const stop = learnerStore.subscribe(s => {
        if (s.consents.voice !== true) controller.abort();
      });
      const upload = account.tone(ticket.run, slot, wav, speechAllowed, controller.signal).catch(() => {}).finally(() => {
        new Uint8Array(wav).fill(0);
        stop();
        pending.delete(upload);
      });
      pending.add(upload);
    },
    async finish(first: readonly VerifiedAnswer[]) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([Promise.allSettled([...pending]), new Promise(resolve => { timer = setTimeout(resolve, 1800); })]);
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (!navigator.onLine) return;
      const answers: Answer[] = [];
      for (const [i, ref] of refs.entries()) if (ref.type !== 'teach' && ref.type !== 'trace' && ref.type !== 'traceLetter') {
        const a = first[i];
        if (ref.type === 'story' && Array.isArray(a) && a.every(x => typeof x === 'string')) answers.push({ story: a as string[] });
        else if (typeof a === 'string' || (Array.isArray(a) && a.every(x => typeof x === 'number'))) answers.push(a as string | number[]);
        else answers.push(null);
      }
      try {
        return await account.finish({ ...ticket, answers });
      } catch (error) {
        // Lượt cũ đã hết hạn (409) hoặc đã bị dọn (404) trên Gateway chưa cập nhật: nộp vào lượt mới, câu khách quan
        // vẫn được tính. Mở lượt mới vẫn qua kiểm lần bật chia sẻ và điều kiện trên Gateway.
        const status = (error as { status?: unknown } | null)?.status;
        if (!reuse || (status !== 409 && status !== 404)) throw error;
        const fresh = await open();
        if (!fresh) return;
        onRun?.({ run: fresh.run, at: Date.now(), revision });
        return account.finish({ ...fresh, answers });
      }
    },
  };
}

export function openLessonProof(
  ranked: Ranked, refs: readonly ExerciseRef[], answers: readonly VerifiedAnswer[], complete: Promise<boolean>,
  resume?: ProofRun, onRun?: (run: ProofRun) => void
) {
  const dialect = learnerStore.getState().preferences.dialect;
  if (ranked.kind === 'lesson') void beginDiligence(ranked.target, dialect, refs, slot => {
    const a = answers[slot];
    return typeof a === 'string' || (Array.isArray(a) && a.every(x => typeof x === 'number')) ? a as string | number[] : undefined;
  }, complete).catch(() => {});
  const xp = openVerifiedXp({ ...ranked, dialect }, refs, resume, onRun).catch(() => null);
  let active: Awaited<typeof xp>;
  void xp.then(value => { active = value; });
  void complete.then(async online => { if (online) await (await xp)?.finish(answers); }).catch(() => {});
  return {
    slot(slot: number) {
      const ready = active;
      return ready ? {
        speak: () => ready.getSpeak(slot),
        tone: (wav: ArrayBuffer) => ready.tone(slot, wav),
      } : undefined;
    },
  };
}

export type VerifiedProof = ReturnType<typeof openLessonProof>;
