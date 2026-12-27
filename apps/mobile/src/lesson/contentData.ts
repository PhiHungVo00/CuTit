/**
 * Đọc trực tiếp dữ liệu JSON gốc từ `packages/content/src/data/` (không sao chép,
 * không bịa dữ liệu). Dùng đường dẫn tương đối để chạy được cả khi gói
 * `@vietlearning/content` chưa build `dist/` (giống CI `mobile-rn-apk.yml`).
 */
import unit0a from '../../../../packages/content/src/data/course/unit-0a.json';
import unit0b from '../../../../packages/content/src/data/course/unit-0b.json';
import unit0c from '../../../../packages/content/src/data/course/unit-0c.json';
import unit0d from '../../../../packages/content/src/data/course/unit-0d.json';
import unit0e from '../../../../packages/content/src/data/course/unit-0e.json';
import unit0f from '../../../../packages/content/src/data/course/unit-0f.json';
import unit0g from '../../../../packages/content/src/data/course/unit-0g.json';
import unit1 from '../../../../packages/content/src/data/course/unit-1.json';
import unit2 from '../../../../packages/content/src/data/course/unit-2.json';
import unit3 from '../../../../packages/content/src/data/course/unit-3.json';
import lettersData from '../../../../packages/content/src/data/course/letters.json';
import rimesData from '../../../../packages/content/src/data/course/rimes.json';
import syllablesData from '../../../../packages/content/src/data/course/syllables.json';
import wordsData from '../../../../packages/content/src/data/course/words.json';
import courseSentencesData from '../../../../packages/content/src/data/course/sentences.json';
import oldSentencesData from '../../../../packages/content/src/data/sentences.json';
import storiesData from '../../../../packages/content/src/data/course/stories.json';
import mediaData from '../../../../packages/content/src/data/course/media.json';
import situationsData from '../../../../packages/content/src/data/course/situations.json';
import tonesData from '../../../../packages/content/src/data/tones.json';
import honorificsData from '../../../../packages/content/src/data/honorifics.json';
import dialectsData from '../../../../packages/content/src/data/dialects.json';
import {
  lessonSupported,
  setLessonMinBuilds,
  setRuntimeAppBuild,
  setTestOutMinBuilds,
  testOutSupported,
} from '../../../../packages/content/src/source';

/** Khớp `versionToBuild` của bản web đầu tiên hỗ trợ tô chữ (`apps/host-shell` 1.0.60, `MIN_APP_BUILD_BY_TYPE.trace`). */
export const RN_APP_BUILD = 1_000_060;
setRuntimeAppBuild(RN_APP_BUILD);

export {
  lessonSupported,
  setLessonMinBuilds,
  setRuntimeAppBuild,
  setTestOutMinBuilds,
  testOutSupported,
};

/** Trùng `TRACE_GLYPHS` của `packages/content/src/course/course.ts`. */
export const TRACE_GLYPHS = [
  'a', 'ă', 'â', 'b', 'c', 'd', 'đ', 'e', 'ê', 'g', 'h', 'i', 'k', 'l', 'm', 'n', 'o', 'ô', 'ơ', 'p', 'q', 'r', 's',
  't', 'u', 'ư', 'v', 'x', 'y', 'huyen', 'sac', 'hoi', 'nga', 'nang',
] as const;
export type TraceGlyph = (typeof TRACE_GLYPHS)[number];

export type ToneId = 'ngang' | 'huyen' | 'sac' | 'hoi' | 'nga' | 'nang';

export interface ToneReference {
  id: ToneId;
  name: string;
  mark: string;
  syllable: string;
  meaning: string;
  description: string;
  nameEn: string;
  markEn: string;
  meaningEn: string;
  descriptionEn: string;
  contour: readonly number[];
}

export type TeachTarget = {
  kind: 'word' | 'syllable' | 'letter' | 'rime';
  id: string;
};

export interface Letter {
  id: string;
  glyph: string;
  kind: 'vowel' | 'consonant' | 'digraph';
  sound: string;
  nameAlt?: string;
  spellingNote?: string;
  spellingNoteEn?: string;
  reviewed: boolean;
}

export interface Rime {
  id: string;
  text: string;
  regionNote?: string;
  regionNoteEn?: string;
  reviewed: boolean;
}

export interface Syllable {
  id: string;
  text: string;
  onset: string | null;
  rime: string;
  tone: ToneId;
  en?: string;
  image?: string;
  reviewed: boolean;
}

export interface MediaAsset {
  id: string;
  kind: 'image';
  altVi: string;
  altEn: string;
  file?: string;
  reviewed: boolean;
}

export interface CourseWord {
  id: string;
  vi: string;
  en: string;
  note?: string;
  noteEn?: string;
  image?: string;
  reviewed: boolean;
}

export interface SentenceToken {
  text: string;
  tag: string;
}

export interface SentenceBank {
  id: string;
  translation: string;
  tokens: SentenceToken[];
  accepted: number[][];
  grammar?: string;
  grammarEn?: string;
}

export interface HonorificPair {
  id: string;
  relationName: string;
  relationNameEn?: string;
  speaker: string;
  listener: string;
  example: string;
  explanation: string;
  explanationEn?: string;
}

export interface DialectEntry {
  id: string;
  meaning: string;
  north: string;
  central: string;
  south: string;
}

export interface Situation {
  id: string;
  scene: string;
  sceneEn?: string;
  a6: {
    speaker: string;
    listener: string;
    pairId: string;
    explanation: string;
    explanationEn?: string;
  };
}

export type ExerciseRef =
  | { type: 'meaning'; word: string; dir: 'vi-en' | 'en-vi' }
  | { type: 'listen'; word: string }
  | { type: 'fill'; sentence: string; blank: number }
  | { type: 'build'; sentence: string }
  | { type: 'tone'; tone: ToneId; word: string }
  | { type: 'pronoun'; pair: string }
  | { type: 'dialect'; entry: string; region: 'central' | 'south' }
  | { type: 'speak'; sentence: string }
  | { type: 'situation'; situation: string }
  | { type: 'story'; story: string }
  | { type: 'teach'; target: TeachTarget }
  | { type: 'pickImage'; target: { kind: 'word' | 'syllable'; id: string } }
  | { type: 'listenPick'; target: { kind: 'syllable' | 'letter' | 'rime'; id: string } }
  | { type: 'assemble'; syllable: string }
  | { type: 'trace'; glyph: TraceGlyph };

export interface Lesson {
  id: string;
  title: string;
  titleEn: string;
  roleplay?: string;
  exercises: ExerciseRef[];
}

export interface Unit {
  id: string;
  level: 'A1';
  group?: 'intro';
  title: string;
  titleEn: string;
  icon: string;
  reviewed: boolean;
  lessons: Lesson[];
  testOut: ExerciseRef[];
}

export interface Course {
  id: string;
  units: Unit[];
}

export interface TeachContent {
  text: string;
  sound?: string;
  meaning?: string;
  note?: string;
  noteEn?: string;
  image?: string;
}

export const COURSE: Course = {
  id: 'vi-a1',
  units: [
    unit0a,
    unit0b,
    unit0c,
    unit0d,
    unit0e,
    unit0f,
    unit0g,
    unit1,
    unit2,
    unit3,
  ] as Unit[],
};

export const LETTERS = lettersData as Letter[];
export const RIMES = rimesData as Rime[];
export const SYLLABLES = syllablesData as Syllable[];
export const WORDS = wordsData as CourseWord[];
export const SENTENCES = [
  ...(oldSentencesData as unknown as SentenceBank[]),
  ...(courseSentencesData as unknown as SentenceBank[]),
];
export const MEDIA = mediaData as MediaAsset[];
export const TONES = tonesData as ToneReference[];
export const HONORIFIC_PAIRS = honorificsData as unknown as HonorificPair[];
export const DIALECT_ENTRIES = dialectsData as unknown as DialectEntry[];
export const SITUATIONS = situationsData as unknown as Situation[];

const letterMap = new Map(LETTERS.map(x => [x.id, x]));
const rimeMap = new Map(RIMES.map(x => [x.id, x]));
const syllableMap = new Map(SYLLABLES.map(x => [x.id, x]));
const wordMap = new Map(WORDS.map(x => [x.id, x]));
const sentenceMap = new Map(SENTENCES.map(x => [x.id, x]));
const mediaMap = new Map(MEDIA.map(x => [x.id, x]));
const toneMap = new Map(TONES.map(x => [x.id, x]));
const situationMap = new Map(SITUATIONS.map(x => [x.id, x]));
const storyMap = new Map(storiesData.map(story => [story.id, story]));
export const findStory = (id: string) => storyMap.get(id);
const lessonMap = new Map<string, { unit: Unit; lesson: Lesson; index: number }>();

for (const unit of COURSE.units) {
  unit.lessons.forEach((lesson, index) => {
    lessonMap.set(lesson.id, { unit, lesson, index });
  });
}

export const getCourse = (): Course => COURSE;
export const findLesson = (id: string) => lessonMap.get(id);
export const findLetter = (id: string) => letterMap.get(id);
export const findRime = (id: string) => rimeMap.get(id);
export const findSyllable = (id: string) => syllableMap.get(id);
export const findWord = (id: string) => wordMap.get(id);
export const findSentence = (id: string) => sentenceMap.get(id);
export const findMedia = (id: string) => mediaMap.get(id);
export const findSituation = (id: string) => situationMap.get(id);
export const getTone = (id: ToneId): ToneReference | undefined => toneMap.get(id);

export function isIntroUnit(unit: Unit): boolean {
  return unit.group === 'intro';
}

export function sentenceText(s: SentenceBank): string {
  return s.accepted[0].map(i => s.tokens[i].text).join(' ');
}

export function rimeText(id: string): string | undefined {
  if (id.startsWith('l')) {
    const letter = findLetter(id);
    return letter?.kind === 'vowel' ? letter.glyph : undefined;
  }
  return findRime(id)?.text;
}

export function findTeachContent({ kind, id }: TeachTarget): TeachContent | undefined {
  switch (kind) {
    case 'word': {
      const word = findWord(id);
      return (
        word && {
          text: word.vi,
          meaning: word.en,
          note: word.note,
          noteEn: word.noteEn,
          image: word.image,
        }
      );
    }
    case 'letter': {
      const letter = findLetter(id);
      return (
        letter && {
          text: letter.glyph,
          sound: letter.sound,
          note: letter.spellingNote,
          noteEn: letter.spellingNoteEn,
        }
      );
    }
    case 'rime': {
      const rime = findRime(id);
      return (
        rime && {
          text: rime.text,
          note: rime.regionNote,
          noteEn: rime.regionNoteEn,
        }
      );
    }
    case 'syllable': {
      const syllable = findSyllable(id);
      return (
        syllable && {
          text: syllable.text,
          meaning: syllable.en,
          image: syllable.image,
        }
      );
    }
  }
}

interface IntroOrder {
  targets: Map<string, { position: number; lessonId: string }>;
  assemblies: Map<string, number>;
}

let cachedIntroOrder: IntroOrder | undefined;

function getIntroOrder(): IntroOrder {
  if (cachedIntroOrder) return cachedIntroOrder;
  const targets: IntroOrder['targets'] = new Map();
  const assemblies: IntroOrder['assemblies'] = new Map();
  let position = 0;
  for (const unit of COURSE.units) {
    for (const lesson of unit.lessons) {
      for (const ref of lesson.exercises) {
        position += 1;
        if (ref.type === 'assemble' && !assemblies.has(ref.syllable)) {
          assemblies.set(ref.syllable, position);
        }
        if ('target' in ref && ref.target.kind !== 'word') {
          const key = `${ref.target.kind}:${ref.target.id}`;
          if (!targets.has(key)) {
            targets.set(key, { position, lessonId: lesson.id });
          }
        }
      }
    }
  }
  cachedIntroOrder = { targets, assemblies };
  return cachedIntroOrder;
}

/** Port từ `packages/content/src/course/introPieces.ts`. */
export function introPieceIds({
  id,
  onset,
  rime,
}: Syllable): { onsets: string[]; rimes: string[] } {
  const { targets, assemblies } = getIntroOrder();
  const rimeKind = rime.startsWith('l') ? 'letter' : 'rime';
  const limit =
    assemblies.get(id) ??
    Math.max(
      targets.get(`letter:${onset}`)?.position ?? -Infinity,
      targets.get(`${rimeKind}:${rime}`)?.position ?? -Infinity,
    );
  const learned = (kind: 'letter' | 'rime', piece: string) =>
    (targets.get(`${kind}:${piece}`)?.position ?? Infinity) < limit;

  return {
    onsets: [
      ...LETTERS.filter(
        letter =>
          letter.kind !== 'vowel' &&
          letter.id !== onset &&
          learned('letter', letter.id),
      ).map(letter => letter.id),
      ...(onset === null ? [] : [onset]),
    ],
    rimes: [
      ...LETTERS.filter(
        letter =>
          letter.kind === 'vowel' &&
          letter.id !== rime &&
          learned('letter', letter.id),
      ).map(letter => letter.id),
      ...RIMES.filter(
        entry => entry.id !== rime && learned('rime', entry.id),
      ).map(entry => entry.id),
      rime,
    ],
  };
}

const SPELLING_GROUPS = [
  ['c', 'k', 'q'],
  ['g', 'gh'],
  ['ng', 'ngh'],
];

export function introSpellingTwins(onsetId: string): string[] {
  const onset = findLetter(onsetId);
  if (!onset) return [];
  const group = SPELLING_GROUPS.find(glyphs => glyphs.includes(onset.glyph));
  if (!group) return [];
  return LETTERS.filter(
    letter => letter.id !== onsetId && group.includes(letter.glyph),
  ).map(({ id }) => id);
}

type IntroKind = Exclude<TeachTarget['kind'], 'word'>;

/** Port từ `packages/content/src/course/intro.ts`. */
export function introChoicePools({
  kind,
  id,
}: {
  kind: IntroKind;
  id: string;
}): string[][] {
  const { targets } = getIntroOrder();
  const targetSlot = targets.get(`${kind}:${id}`);
  const targetPosition = targetSlot?.position ?? -Infinity;
  const positionOf = (entry: { id: string }) =>
    targets.get(`${kind}:${entry.id}`)?.position ?? -Infinity;
  const before = (entry: { id: string }) => {
    const pos = positionOf(entry);
    return entry.id !== id && (pos === -Infinity || pos < targetPosition);
  };
  const later = <T extends { id: string }>(entries: readonly T[]) =>
    entries
      .filter(entry => positionOf(entry) > targetPosition)
      .sort((a, b) => positionOf(a) - positionOf(b));

  switch (kind) {
    case 'letter': {
      const seen = LETTERS.filter(before).map(x => x.glyph);
      if (seen.length >= 2) return [seen];
      const letterKind = findLetter(id)?.kind;
      const near = later(LETTERS.filter(x => x.kind === letterKind)).map(
        x => x.glyph,
      );
      return [[...seen, ...near.slice(0, 2)]];
    }
    case 'rime': {
      const inSameLesson = (entry: { id: string }) =>
        targetSlot !== undefined &&
        targets.get(`rime:${entry.id}`)?.lessonId === targetSlot.lessonId;
      const sameLesson = RIMES.filter(x => x.id !== id && inSameLesson(x));
      const seen = RIMES.filter(x => before(x) && !inSameLesson(x));
      const missing = 2 - sameLesson.length - seen.length;
      if (missing > 0) {
        seen.push(...later(RIMES.filter(x => !inSameLesson(x))).slice(0, missing));
      }
      return [sameLesson.map(x => x.text), seen.map(x => x.text)];
    }
    case 'syllable': {
      const target = findSyllable(id);
      if (!target) return [];
      const seen = SYLLABLES.filter(before);
      if (seen.length < 3) seen.push(...later(SYLLABLES).slice(0, 3 - seen.length));
      return [
        seen
          .filter(x => x.rime === target.rime && x.onset !== target.onset)
          .map(x => x.text),
        seen
          .filter(x => x.onset === target.onset && x.tone !== target.tone)
          .map(x => x.text),
        seen.map(x => x.text),
      ];
    }
  }
}

export function introToneSiblings(syllableId: string): string[] {
  const target = findSyllable(syllableId);
  if (!target) return [];
  return SYLLABLES.filter(
    x =>
      x.id !== target.id &&
      x.onset === target.onset &&
      x.rime === target.rime &&
      x.tone !== target.tone,
  ).map(x => x.text);
}
