import letterData from '../data/course/letters.json' with { type: 'json' };
import rimeData from '../data/course/rimes.json' with { type: 'json' };
import syllableData from '../data/course/syllables.json' with { type: 'json' };
import mediaData from '../data/course/media.json' with { type: 'json' };
import { findWord, type Letter, type MediaAsset, type Rime, type Syllable, type TeachTarget, type Unit } from './course.js';

// Các test của contracts kiểm toàn bộ dữ liệu JSON theo schema của khóa học.
export const LETTERS: readonly Letter[] = letterData as Letter[];
export const RIMES: readonly Rime[] = rimeData;
export const SYLLABLES: readonly Syllable[] = syllableData as Syllable[];
export const MEDIA: readonly MediaAsset[] = mediaData as MediaAsset[];

const LETTER_BY_ID = new Map(LETTERS.map((entry) => [entry.id, entry]));
const RIME_BY_ID = new Map(RIMES.map((entry) => [entry.id, entry]));
const SYLLABLE_BY_ID = new Map(SYLLABLES.map((entry) => [entry.id, entry]));
const MEDIA_BY_ID = new Map(MEDIA.map((entry) => [entry.id, entry]));

export const findLetter = (id: string): Letter | undefined => LETTER_BY_ID.get(id);
export const findRime = (id: string): Rime | undefined => RIME_BY_ID.get(id);
export const findSyllable = (id: string): Syllable | undefined => SYLLABLE_BY_ID.get(id);
export const findMedia = (id: string): MediaAsset | undefined => MEDIA_BY_ID.get(id);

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

const numericId = (id: string) => Number(id.slice(1));

/** Các nhóm nhiễu theo độ gần âm; nhóm cuối lấy các mục đã học trước. */
export function introChoicePools({ kind, id }: { kind: Exclude<TeachTarget['kind'], 'word'>; id: string }): string[][] {
  const before = (entry: { id: string }) => numericId(entry.id) < numericId(id);
  switch (kind) {
    case 'letter': {
      const seen = LETTERS.filter(before).map(({ glyph }) => glyph);
      if (seen.length >= 2) return [seen];
      // Chữ đầu tiên chưa có mấy chữ đã học: bổ sung chữ cùng loại gần nhất để câu luôn có ít nhất 3 lựa chọn
      const kind = findLetter(id)?.kind;
      const near = LETTERS.filter((entry) => entry.id !== id && !before(entry) && entry.kind === kind)
        .sort((a, b) => numericId(a.id) - numericId(b.id)).map(({ glyph }) => glyph);
      return [[...seen, ...near.slice(0, 2)]];
    }
    case 'rime':
      return [RIMES.filter(before).map(({ text }) => text)];
    case 'syllable': {
      const target = findSyllable(id);
      if (!target) return [];
      return [
        SYLLABLES.filter((entry) => entry.rime === target.rime && entry.onset !== target.onset).map(({ text }) => text),
        SYLLABLES.filter((entry) => entry.onset === target.onset && entry.tone !== target.tone).map(({ text }) => text),
        SYLLABLES.filter(before).map(({ text }) => text),
      ];
    }
  }
}

/** Mã âm đầu và vần đã gặp, theo số thứ tự của mảnh đích. */
export function introPieceIds({ onset, rime }: Syllable): { onsets: string[]; rimes: string[] } {
  const onsetLimit = numericId(onset ?? rime);
  const rimeLimit = numericId(rime);
  return {
    onsets: LETTERS.filter((letter) => letter.kind !== 'vowel' && numericId(letter.id) <= onsetLimit).map(({ id }) => id),
    rimes: [...LETTERS.filter((letter) => letter.kind === 'vowel'), ...RIMES]
      .filter((entry) => numericId(entry.id) <= rimeLimit).map(({ id }) => id),
  };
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
