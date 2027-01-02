import { findWord, type TeachTarget, type Unit } from './course.js';
import {
  contentRevision, findLetter, findRime, findSyllable, getCourse, getLetters, getRimes, getSyllables,
} from '../source.js';

export { findLetter, findMedia, findRime, findSyllable, getLetters, getMedia, getRimes, getSyllables } from '../source.js';

interface TeachContent {
  text: string;
  sound?: string;
  meaning?: string;
  note?: string;
  noteEn?: string;
  image?: string;
}

/** Dùng chung tên hiển thị và mẫu đọc khi dựng bài tập và gói âm thanh. */
export function findTeachContent({ kind, id }: TeachTarget): TeachContent | undefined {
  switch (kind) {
    case 'word': {
      const word = findWord(id);
      return word && { text: word.vi, meaning: word.en, note: word.note, noteEn: word.noteEn, image: word.image };
    }
    case 'letter': {
      const letter = findLetter(id);
      return letter && { text: letter.glyph, sound: letter.sound, note: letter.spellingNote, noteEn: letter.spellingNoteEn };
    }
    case 'rime': {
      const rime = findRime(id);
      return rime && { text: rime.text, note: rime.regionNote, noteEn: rime.regionNoteEn };
    }
    case 'syllable': {
      const syllable = findSyllable(id);
      return syllable && { text: syllable.text, meaning: syllable.en, image: syllable.image };
    }
  }
}

export function teachTargetText(target: TeachTarget): string | undefined {
  return findTeachContent(target)?.text;
}

type IntroKind = Exclude<TeachTarget['kind'], 'word'>;

interface IntroOrder {
  revision: number;
  targets: Map<string, { position: number; lessonId: string }>;
  assemblies: Map<string, number>;
  reviewAssemblies: Map<string, number>;
  lessonAssemblies: Map<string, number>;
  taughtSyllableOnsets: Map<string, number>;
}

let introOrder: IntroOrder | undefined;

export function getIntroOrder(): IntroOrder {
  const revision = contentRevision();
  if (introOrder?.revision === revision) return introOrder;

  const targets: IntroOrder['targets'] = new Map();
  const assemblies: IntroOrder['assemblies'] = new Map();
  const reviewAssemblies: IntroOrder['reviewAssemblies'] = new Map();
  const lessonAssemblies: IntroOrder['lessonAssemblies'] = new Map();
  const taughtSyllableOnsets: IntroOrder['taughtSyllableOnsets'] = new Map();
  let position = 0;
  let seenConsonant = false;
  for (const unit of getCourse().units) {
    for (const lesson of unit.lessons) {
      for (const ref of lesson.exercises) {
        position += 1;
        if (ref.type === 'assemble') {
          const key = `${lesson.id}:${ref.syllable}`;
          if (!lessonAssemblies.has(key)) lessonAssemblies.set(key, position);
          if (!assemblies.has(ref.syllable)) assemblies.set(ref.syllable, position);
          if (seenConsonant && !reviewAssemblies.has(ref.syllable)) {
            reviewAssemblies.set(ref.syllable, position);
          }
        }
        if (ref.type === 'teach' && ref.target.kind === 'syllable') {
          const onset = findSyllable(ref.target.id)?.onset;
          if (onset && !taughtSyllableOnsets.has(onset)) taughtSyllableOnsets.set(onset, position);
        }
        if ('target' in ref && ref.target.kind !== 'word') {
          const key = `${ref.target.kind}:${ref.target.id}`;
          if (!targets.has(key)) targets.set(key, { position, lessonId: lesson.id });
          if (ref.target.kind === 'letter') {
            const letter = findLetter(ref.target.id);
            if (letter && letter.kind !== 'vowel') seenConsonant = true;
          }
        }
      }
    }
  }
  introOrder = { revision, targets, assemblies, reviewAssemblies, lessonAssemblies, taughtSyllableOnsets };
  return introOrder;
}

/** Các nhóm nhiễu theo độ gần âm; nhóm cuối lấy các mục đã học trước. */
export function introChoicePools({ kind, id }: { kind: IntroKind; id: string }): string[][] {
  const { targets } = getIntroOrder();
  const targetSlot = targets.get(`${kind}:${id}`);
  const targetPosition = targetSlot?.position ?? -Infinity;
  const positionOf = (entry: { id: string }) => targets.get(`${kind}:${entry.id}`)?.position ?? -Infinity;
  const before = (entry: { id: string }) => {
    const position = positionOf(entry);
    return entry.id !== id && (position === -Infinity || position < targetPosition);
  };
  const later = <T extends { id: string }>(entries: readonly T[]) =>
    entries.filter((entry) => positionOf(entry) > targetPosition)
      .sort((a, b) => positionOf(a) - positionOf(b));

  switch (kind) {
    case 'letter': {
      const letters = getLetters();
      const seen = letters.filter(before).map(({ glyph }) => glyph);
      if (seen.length >= 2) return [seen];
      const letterKind = findLetter(id)?.kind;
      const near = later(letters.filter((entry) => entry.kind === letterKind)).map(({ glyph }) => glyph);
      return [[...seen, ...near.slice(0, 2)]];
    }
    case 'rime': {
      const rimes = getRimes();
      const inSameLesson = (entry: { id: string }) => targetSlot !== undefined
        && targets.get(`rime:${entry.id}`)?.lessonId === targetSlot.lessonId;
      const sameLesson = rimes.filter((entry) => entry.id !== id && inSameLesson(entry));
      const seen = rimes.filter((entry) => before(entry) && !inSameLesson(entry));
      const missing = 2 - sameLesson.length - seen.length;
      if (missing > 0) {
        seen.push(...later(rimes.filter((entry) => !inSameLesson(entry))).slice(0, missing));
      }
      return [sameLesson.map(({ text }) => text), seen.map(({ text }) => text)];
    }
    case 'syllable': {
      const target = findSyllable(id);
      if (!target) return [];
      const syllables = getSyllables();
      const seen = syllables.filter(before);
      if (seen.length < 3) seen.push(...later(syllables).slice(0, 3 - seen.length));
      return [
        seen.filter((entry) => entry.rime === target.rime && entry.onset !== target.onset).map(({ text }) => text),
        seen.filter((entry) => entry.onset === target.onset && entry.tone !== target.tone).map(({ text }) => text),
        seen.map(({ text }) => text),
      ];
    }
  }
}

export function isIntroUnit(unit: Unit): boolean {
  return unit.group === 'intro';
}

export function rimeText(id: string): string | undefined {
  if (id.startsWith('l')) {
    const letter = findLetter(id);
    return letter?.kind === 'vowel' ? letter.glyph : undefined;
  }
  return findRime(id)?.text;
}
