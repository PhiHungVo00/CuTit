import tonesData from '../../../../packages/content/src/data/tones.json';
import { setRuntimeAppBuild } from '../../../../packages/content/src/source';

/** Build tối thiểu theo thang `versionToBuild` với web: 1.1.0 (1_001_000) chưa hỗ trợ nét tô mới, >= 1.1.1 (1_001_001) có hỗ trợ. */
export const RN_APP_BUILD = 1_001_001;
setRuntimeAppBuild(RN_APP_BUILD);

export {
  findLesson, findLetter, findMedia, findRime, findSentence, findSituation, findStory, findSyllable, findWord,
  getAllSentences, getCourse, getCourseWords, getLetters, getSyllables, lessonSupported, setLessonMinBuilds,
  setRuntimeAppBuild, setTestOutMinBuilds, testOutSupported,
} from '../../../../packages/content/src/source';
export { TRACE_GLYPHS, sentenceText } from '../../../../packages/content/src/course/course';
export type { ExerciseRef, Lesson, Unit, TraceTarget as TraceGlyph, Syllable, TeachTarget } from '../../../../packages/content/src/course/course';
import type { SentenceBank as CourseSentence } from '../../../../packages/content/src/sentences/sentences';
export type SentenceBank = CourseSentence & { grammar?: string; grammarEn?: string };
export type { ToneId } from '../../../../packages/content/src/pitch/PitchReferenceFlyweight';
export { findTeachContent, introChoicePools, isIntroUnit, rimeText } from '../../../../packages/content/src/course/intro';
export { introPieceIds, introSpellingTwins, introToneSiblings } from '../../../../packages/content/src/course/introPieces';
export { dialogueForLesson, type Dialogue, type DialogueNode } from '../../../../packages/content/src/course/dialogues';
export { packDialect } from '../../../../packages/content/src/course/speakable';
export { getDialectEntries, localizeText } from '../../../../packages/content/src/dialects/dialectMap';
export { getHonorificPairs } from '../../../../packages/content/src/honorifics/HonorificInterpreter';

import type { ToneId } from '../../../../packages/content/src/pitch/PitchReferenceFlyweight';

type ToneReference = (typeof tonesData)[number] & { id: ToneId };

export const TONES = tonesData as ToneReference[];
const toneMap = new Map(TONES.map(tone => [tone.id, tone]));
export const getTone = (id: ToneId) => toneMap.get(id);
