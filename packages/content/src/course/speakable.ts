/**
 * Danh sách văn bản cần đọc của một gói âm thanh (unit × miền) — NGUỒN DUY NHẤT cho script dựng sẵn TTS (Gateway)
 * và cho client tra gói (packages/exercises). Văn bản đã đổi từ theo miền (A7) trừ từ của bài luyện thanh.
 */
import { localizeText, type Dialect } from '../dialects/dialectMap.js';
import { findSentence, findWord, sentenceText, type ExerciseRef, type Unit } from './course.js';
import { getCourse } from '../source.js';
import { findSyllable, findTeachContent, isIntroUnit } from './intro.js';
import { TONE_SETS } from '../pitch/toneSets.js';
import { findStory } from './stories.js';

function textsOf(ref: ExerciseRef, dialect: Dialect): string[] {
  switch (ref.type) {
    case 'meaning':
    case 'listen': {
      const w = findWord(ref.word);
      return w ? [localizeText(w.vi, dialect)] : [];
    }
    case 'build':
    case 'fill':
    case 'speak': {
      const s = findSentence(ref.sentence);
      return s ? [localizeText(sentenceText(s), dialect)] : [];
    }
    case 'tone':
      return [ref.word.normalize('NFC')];
    case 'story':
      // mỗi câu thoại một tệp: trình phát tra đúng chuỗi localizeText(câu, miền)
      return findStory(ref.story)?.lines.map((l) => localizeText(l.text, dialect)) ?? [];
    case 'teach':
    case 'listenPick':
    case 'pickImage': {
      const content = findTeachContent(ref.target);
      if (!content) return [];
      const { text, sound } = content;
      if (ref.target.kind === 'word') return [localizeText(text, dialect)];
      if (sound) return [sound, text];
      return [text];
    }
    case 'assemble': {
      const syllable = findSyllable(ref.syllable);
      return syllable ? [syllable.text] : [];
    }
    default:
      return [];
  }
}

/** Phần Nhập môn dùng giọng Bắc thống nhất, phần còn lại theo lựa chọn người học. */
export function packDialect(unit: Unit, dialect: Dialect): Dialect {
  return isIntroUnit(unit) ? 'north' : dialect;
}

/**
 * Văn bản đọc của gói `pack` cho miền `dialect`, bỏ trùng theo NFC, giữ thứ tự xuất hiện.
 * `pack` = id unit (vd. "u1") hoặc "tones" (các âm tiết của phòng tập thanh điệu, không đổi theo A7).
 */
export function speakableTexts(pack: string, dialect: Dialect): string[] {
  if (pack === 'tones') return [...new Set(TONE_SETS.flatMap((s) => Object.values(s.forms).map((f) => f!.vi.normalize('NFC'))))];
  const unit = getCourse().units.find((u) => u.id === pack);
  if (!unit || packDialect(unit, dialect) !== dialect) return [];
  const refs = [...unit.lessons.flatMap((l) => l.exercises), ...unit.testOut];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of refs.flatMap((r) => textsOf(r, dialect))) {
    const k = t.normalize('NFC').trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}
