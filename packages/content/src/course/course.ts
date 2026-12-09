/**
 * Mô hình khóa học (GĐ1): Course → Unit → Lesson → ExerciseRef.
 * ExerciseRef chỉ THAM CHIẾU id nội dung có sẵn (câu ghép, cặp xưng hô, từ phương ngữ, thanh điệu)
 * hoặc từ/câu mới của khóa học (words.json `w*`, sentences.json `cs*`). Bài tập cụ thể (lựa chọn, nhiễu)
 * do packages/exercises dựng từ ref. Cờ reviewed: false = bản nháp; đã duyệt hết ở đợt DUYET-NOI-DUNG (docs/nhat-ky/DUYET-NOI-DUNG.md).
 */
import unit0a from '../data/course/unit-0a.json' with { type: 'json' };
import unit1 from '../data/course/unit-1.json' with { type: 'json' };
import unit2 from '../data/course/unit-2.json' with { type: 'json' };
import unit3 from '../data/course/unit-3.json' with { type: 'json' };
import wordData from '../data/course/words.json' with { type: 'json' };
import courseSentenceData from '../data/course/sentences.json' with { type: 'json' };
import { SENTENCE_ITEMS, type SentenceBank } from '../sentences/sentences.js';
import type { ToneId } from '../pitch/PitchReferenceFlyweight.js';

export type TeachTarget = { kind: 'word' | 'syllable' | 'letter' | 'rime'; id: string };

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
  source: 'fluent' | 'ai' | 'other';
  license: string;
  credit: string;
  fluentName?: string;
  altVi: string;
  altEn: string;
  /** tên tệp bất biến trong `content/media/` (băm + đuôi) */
  file?: string;
  reviewed: boolean;
}

export type ExerciseRef =
  /** trắc nghiệm nghĩa: vi-en = thấy từ Việt chọn nghĩa; en-vi = thấy nghĩa chọn từ Việt */
  | { type: 'meaning'; word: string; dir: 'vi-en' | 'en-vi' }
  /** nghe chọn: nghe từ, chọn chữ viết đúng */
  | { type: 'listen'; word: string }
  /** điền từ vào chỗ trống của câu (s* hoặc cs*) */
  | { type: 'fill'; sentence: string; blank: number }
  /** ghép câu, chấm bằng A8 */
  | { type: 'build'; sentence: string }
  /** luyện thanh A1/A2: đọc một từ mang thanh `tone` */
  | { type: 'tone'; tone: ToneId; word: string }
  /** chọn đại từ xưng hô (A6), cặp h* */
  | { type: 'pronoun'; pair: string }
  /** từ theo miền (A7), mục d* */
  | { type: 'dialect'; entry: string; region: 'central' | 'south' }
  /** nói lại câu (A3 + A2, GĐ2): đọc câu (s* hoặc cs*), chấm từng âm tiết */
  | { type: 'speak'; sentence: string }
  /** xưng hô trong ngữ cảnh (A6, GĐ2b): tình huống hs*, đáp án do luật A6 suy ra */
  | { type: 'situation'; situation: string }
  /** truyện ngắn nghe + câu hỏi hiểu (GĐ2b), truyện st* */
  | { type: 'story'; story: string }
  | { type: 'teach'; target: TeachTarget }
  | { type: 'pickImage'; target: { kind: 'word' | 'syllable'; id: string } }
  | { type: 'listenPick'; target: { kind: 'syllable' | 'letter' | 'rime'; id: string } }
  | { type: 'assemble'; syllable: string };

export interface CourseWord {
  id: string;
  vi: string;
  /** nghĩa tiếng Anh (lời giải nghĩa, không phải nội dung học) */
  en: string;
  /** ghi chú tiếng Việt, vd. từ miền khác */
  note?: string;
  /** ghi chú cho giao diện tiếng Anh */
  noteEn?: string;
  image?: string;
  reviewed: boolean;
}

export interface Lesson {
  id: string;
  title: string;
  titleEn: string;
  /** GĐ3: bài nhập vai cuối unit — id kịch bản (scenarios.json); khi có thì `exercises` rỗng */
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
  /** bộ câu cố định của bài “kiểm tra để vượt unit” */
  testOut: ExerciseRef[];
  /** mục phương ngữ d* cho thẻ “miền khác nói thế nào” (GĐ2) */
  dialectNotes?: string[];
}

export interface Course {
  id: string;
  units: Unit[];
}

export const COURSE: Course = { id: 'vi-a1', units: [unit0a, unit1, unit2, unit3] as Unit[] };
export const COURSE_WORDS: readonly CourseWord[] = wordData as CourseWord[];
export const COURSE_SENTENCES: readonly SentenceBank[] = courseSentenceData as SentenceBank[];

const LESSONS = new Map(COURSE.units.flatMap((unit) => unit.lessons.map((lesson, index) => [lesson.id, { unit, lesson, index }] as const)));
const WORDS = new Map(COURSE_WORDS.map((w) => [w.id, w]));
const SENTENCES = new Map([...SENTENCE_ITEMS, ...COURSE_SENTENCES].map((s) => [s.id, s]));

export function findLesson(id: string): { unit: Unit; lesson: Lesson; index: number } | undefined {
  return LESSONS.get(id);
}

export function findWord(id: string): CourseWord | undefined {
  return WORDS.get(id);
}

/** Tìm trong cả kho 60 câu cũ (s*) lẫn câu mới của khóa học (cs*) */
export function findSentence(id: string): SentenceBank | undefined {
  return SENTENCES.get(id);
}

/** Mọi câu ghép (kho cũ + khóa học), dùng làm nguồn nhiễu cho bài điền từ */
export const ALL_SENTENCES: readonly SentenceBank[] = [...SENTENCE_ITEMS, ...COURSE_SENTENCES];

/** Câu chuẩn của một câu ghép (thứ tự accepted[0]): dùng chung cho câu đọc mẫu, câu cần nói lại, gói âm thanh */
export function sentenceText(s: SentenceBank): string {
  return s.accepted[0].map((i) => s.tokens[i].text).join(' ');
}
