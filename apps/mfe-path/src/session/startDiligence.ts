import { diligenceAccount } from '@vietlearning/api-client/diligence';
import { diligenceDigest, isDiligenceQuestion, getCourseWords, getAllSentences, type Dialect, type ExerciseRef } from '@vietlearning/content';

export async function beginDiligence(
  target: string, dialect: Dialect,
  refs: readonly ExerciseRef[], answerAt: (slot: number) => string | number[] | undefined, complete: Promise<boolean>
) {
  const slots = refs.flatMap((ref, slot) => isDiligenceQuestion(ref) ? [slot] : []);
  if (!slots.length) return null;
  const words = getCourseWords(), sentences = getAllSentences();
  const account = await diligenceAccount();
  if (!account || !(await account.ready()).active ||
      getCourseWords() !== words || getAllSentences() !== sentences) return null;
  const contentHash = await diligenceDigest(refs, dialect, { words, sentences });
  const ticket = await account.start({ target, dialect, contentHash });
  // Chỉ ghi chung khi hoàn tất cả phiên còn mạng; không lưu hoặc gửi bù.
  if (!ticket || !(await complete) || !navigator.onLine || slots.some(i => answerAt(i) === undefined)) return null;
  return account.finish({ ...ticket, answers: slots.map(i => answerAt(i)!) });
}
