import { diligenceAccount } from '@vietlearning/api-client/diligence';
import { diligenceDigest, isDiligenceQuestion, getCourseWords, getAllSentences, type Dialect, type ExerciseRef } from '@vietlearning/content';

export async function beginDiligence(
  lesson: { target: string; dialect: Dialect },
  refs: readonly ExerciseRef[]
) {
  const slots = refs.flatMap((ref, slot) => isDiligenceQuestion(ref) ? [slot] : []);
  if (!slots.length) return null;
  const words = getCourseWords(), sentences = getAllSentences();
  const account = await diligenceAccount();
  if (!account || !(await account.ready()).active ||
      getCourseWords() !== words || getAllSentences() !== sentences) return null;
  const contentHash = await diligenceDigest(refs, lesson.dialect, { words, sentences });
  const ticket = await account.start({ ...lesson, contentHash });
  if (!ticket) return null;
  return (answers: ReadonlyMap<number, string | number[]>) => {
    // Chỉ xác minh khi đã hoàn tất cả phiên. Không lưu hoặc gửi lại khi mất mạng.
    if (!navigator.onLine || slots.some(i => !answers.has(i))) return;
    return account.finish({ ...ticket, answers: slots.map(i => answers.get(i)!) });
  };
}
