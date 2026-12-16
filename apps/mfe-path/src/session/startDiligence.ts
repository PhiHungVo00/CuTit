import { diligenceAccount } from '@vietlearning/api-client/diligence';
import { diligenceDigest, getCourseWords, getAllSentences, type Dialect, type ExerciseRef } from '@vietlearning/content';

export async function beginDiligence(
  lesson: { kind: 'lesson' | 'test'; target: string; dialect: Dialect },
  refs: readonly ExerciseRef[]
) {
  if (refs.some(r => !['teach', 'meaning', 'build', 'pronoun', 'dialect', 'fill'].includes(r.type))) return null;
  const words = getCourseWords(), sentences = getAllSentences();
  const account = await diligenceAccount();
  if (!account) return null;
  const state = await account.state();
  if (state?.mode !== 'on' || !state.revision || getCourseWords() !== words || getAllSentences() !== sentences) return null;
  const contentHash = await diligenceDigest(refs, lesson.dialect, { words, sentences });
  const ticket = await account.start({ ...lesson, contentHash, revision: state.revision });
  if (!ticket) return null;
  return (answers: (string | number[])[]) => account.finish({ ...ticket, answers });
}
