/**
 * Truyện ngắn / đoạn hội thoại nghe (GĐ2b, kế hoạch tổng mục 5 GĐ2 điểm 6): 1 truyện A1 mỗi unit, dùng từ của unit,
 * có câu hỏi hiểu. Mỗi câu thoại là một văn bản đọc riêng (gói âm thanh dựng sẵn theo miền tra theo từng câu).
 * Cờ reviewed (D8): đã duyệt ở đợt DUYET-NOI-DUNG (docs/nhat-ky/DUYET-NOI-DUNG.md).
 */

export interface StoryLine {
  /** tên người nói (không đọc lên) */
  speaker: string;
  text: string;
  /** bản dịch tiếng Anh */
  en: string;
}

export interface StoryQuestion {
  q: string;
  qEn: string;
  answer: string;
  distractors: string[];
}

export interface Story {
  id: string;
  unit: string;
  title: string;
  titleEn: string;
  reviewed: boolean;
  lines: StoryLine[];
  questions: StoryQuestion[];
}

export { getStories, findStory } from '../source.js';
