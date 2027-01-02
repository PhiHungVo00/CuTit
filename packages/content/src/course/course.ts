/**
 * Mô hình khóa học (GĐ1): Course → Unit → Lesson → ExerciseRef.
 * ExerciseRef chỉ THAM CHIẾU id nội dung có sẵn (câu ghép, cặp xưng hô, từ phương ngữ, thanh điệu)
 * hoặc từ/câu mới của khóa học (words.json `w*`, sentences.json `cs*`). Bài tập cụ thể (lựa chọn, nhiễu)
 * do packages/exercises dựng từ ref. Cờ reviewed: false = bản nháp; đã duyệt hết ở đợt DUYET-NOI-DUNG (docs/nhat-ky/DUYET-NOI-DUNG.md).
 */
import type { SentenceBank } from '../sentences/sentences.js';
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
  traceGuide?: { width: number; strokes: string[] };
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
  source?: 'fluent' | 'ai' | 'other';
  license?: string;
  credit?: string;
  fluentName?: string;
  altVi: string;
  altEn: string;
  /** tên tệp bất biến trong `content/media/` (băm + đuôi) */
  file?: string;
  reviewed: boolean;
}

/** Trùng `TRACE_GLYPHS` của contracts (gói này không phụ thuộc contracts); test ở exercises giữ hai bên khớp. */
export const TRACE_GLYPHS = [
  'a', 'ă', 'â', 'b', 'c', 'd', 'đ', 'e', 'ê', 'g', 'h', 'i', 'k', 'l', 'm', 'n', 'o', 'ô', 'ơ', 'p', 'q', 'r', 's', 't', 'u', 'ư', 'v', 'x', 'y', 'huyen', 'sac', 'hoi', 'nga', 'nang',
] as const;
export type TraceGlyph = (typeof TRACE_GLYPHS)[number];
export type TraceTarget = TraceGlyph | `l${number}`;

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
  | { type: 'assemble'; syllable: string }
  /** Tô nét đóng gói sẵn (`TRACE_GLYPHS`). */
  | { type: 'trace'; glyph: TraceGlyph }
  /** Tô nét chữ cái mới do quản trị soạn (`l<số>`); tách dạng riêng để app RN 1.1.0 bỏ qua an toàn. */
  | { type: 'traceLetter'; letter: `l${number}` };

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
  inactive?: true;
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
  inactive?: true;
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

/** Câu chuẩn của một câu ghép (thứ tự accepted[0]): dùng chung cho câu đọc mẫu, câu cần nói lại, gói âm thanh */
export function sentenceText(s: SentenceBank): string {
  return s.accepted[0].map((i) => s.tokens[i].text).join(' ');
}

export { findLesson, findWord, findSentence } from '../source.js';
