import type { Dialect, ExerciseRef, SentenceBank, ToneId, TraceTarget } from '@vietlearning/content';

export type ChoiceVariant = 'meaning' | 'listen' | 'fill' | 'pronoun' | 'dialect' | 'situation' | 'pickImage' | 'listenPick';

/** Bài tập cụ thể đã dựng từ ExerciseRef (lựa chọn + nhiễu đã chọn theo seed) */
export type ExerciseItem =
  | {
      kind: 'choice';
      key: string;
      variant: ChoiceVariant;
      prompt: string;
      /** dòng nội dung tiếng Việt hiển thị dưới đề (vd. câu có chỗ trống) */
      display?: string;
      /** dòng phụ (vd. bản dịch) */
      hint?: string;
      /** chữ được đọc lên (dạng nghe chọn) */
      speak?: string;
      image?: string;
      voice?: Dialect;
      options: string[];
      answer: string;
      explanation: string;
      /** Cặp từ đối chiếu lấy từ chính các phương án nhiễu của bài. */
      glosses?: Record<string, string>;
    }
  | { kind: 'build'; key: string; prompt: string; sentence: SentenceBank }
  | { kind: 'tone'; key: string; prompt: string; tone: ToneId; word: string; voice?: Dialect }
  /** nói lại câu (A3): `text` là câu chuẩn cần đọc (đã đổi theo miền) */
  | { kind: 'speak'; key: string; prompt: string; text: string; translation: string }
  /** truyện ngắn nghe (GĐ2b): câu thoại + câu hỏi hiểu đã đổi theo miền (A7), lựa chọn đã trộn theo seed */
  | { kind: 'story'; key: string; prompt: string; title: string; titleEn: string; lines: StoryItemLine[]; questions: StoryItemQuestion[] }
  /** tô theo nét mẫu (không chấm điểm): chữ cái thường hoặc dấu thanh */
  | { kind: 'trace'; key: string; prompt: string; glyph: TraceTarget }
  | { kind: 'teach'; key: string; text: string; sound?: string; meaning?: string; image?: string; note?: string; voice?: Dialect }
  | {
      kind: 'assemble';
      key: string;
      prompt: string;
      target: { onset: string | null; rime: string; tone: ToneId };
      /** Chuỗi rỗng trong onsets biểu thị mảnh không có âm đầu (null trong target). */
      pieces: { onsets: string[]; rimes: string[]; tones: ToneId[] };
      text: string;
      image?: string;
      voice: Dialect;
    };

export interface StoryItemLine {
  speaker: string;
  text: string;
  en: string;
}

export interface StoryItemQuestion {
  question: string;
  questionEn: string;
  options: string[];
  answer: string;
}

/** Kết quả một bài, mọi dạng bài trả cùng hình dạng */
export interface ExerciseResult {
  /** Cho phiên bài đang học; không lưu đáp án đã chọn vào lịch sử. */
  selected?: string | number[];
  /** Chỉ giữ lựa chọn lần đầu của truyện trong phiên xác minh, không lưu lịch sử. */
  selectedStory?: string[];
  /** Điểm từng câu và ngưỡng đạt của truyện. `correct` chỉ đúng khi trả lời đúng hết. */
  storyScore?: { correct: number; total: number; passed: boolean };
  key: string;
  correct: boolean;
  /** người học bấm “không nghe/nói được lúc này”: không tính đúng/sai */
  skipped: boolean;
  /** chất lượng 0–5 cho SM-2 (A4) */
  quality: number;
  /** đáp án đúng để lưu thẻ ôn */
  answer: string;
  /** mặt trước thẻ ôn khi khác đề chung (vd. câu hỏi sai của truyện) */
  front?: string;
  /** điểm luyện thanh 0–100 (A2) */
  score?: number;
  tone?: ToneId;
}

export type { ExerciseRef };
