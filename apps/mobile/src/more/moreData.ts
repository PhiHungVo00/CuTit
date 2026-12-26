/**
 * Nguồn dữ liệu và helper thuần dùng chung cho 6 màn con mới trong `src/more/`.
 * Đọc trực tiếp JSON gốc từ `packages/content/src/data/` (không sao chép, không bịa dữ liệu)
 * để chạy được cả khi `@vietlearning/content` chưa build `dist/` (theo quy ước `src/lesson/contentData.ts`).
 */
import cultureData from '../../../../packages/content/src/data/culture.json';
import dialectData from '../../../../packages/content/src/data/dialects.json';
import honorificData from '../../../../packages/content/src/data/honorifics.json';
import scenarioData from '../../../../packages/content/src/data/scenarios.json';
import toneData from '../../../../packages/content/src/data/tones.json';
import toneSetsData from '../../../../packages/content/src/data/toneSets.json';
import unit1Data from '../../../../packages/content/src/data/course/unit-1.json';
import unit2Data from '../../../../packages/content/src/data/course/unit-2.json';
import unit3Data from '../../../../packages/content/src/data/course/unit-3.json';
import { Alert } from 'react-native';

export type Dialect = 'north' | 'central' | 'south';
export type ToneId = 'ngang' | 'huyen' | 'sac' | 'hoi' | 'nga' | 'nang';

export interface DialectEntry {
  id: string;
  north: string;
  central: string;
  south: string;
  meaning: string;
  reviewed: boolean;
}

export interface DialectChapter {
  id: string;
  title: string;
  titleEn: string;
  dialectNotes: readonly string[];
}

export interface CultureCard {
  id: string;
  title: string;
  category: string;
  content: string;
  titleEn: string;
  categoryEn: string;
  contentEn: string;
  reviewed: boolean;
}

export interface RoleplayScenario {
  id: string;
  title: string;
  titleEn: string;
  location: string;
  locationEn: string;
  targetDialect: 'all' | 'north' | 'central' | 'south';
  tasks: readonly string[];
  tasksEn: readonly string[];
  unit?: string;
  reviewed?: boolean;
}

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

export interface ToneSet {
  id: string;
  base: string;
  forms: Partial<Record<ToneId, { vi: string; en: string }>>;
  reviewed: boolean;
}

export type RelationCategory =
  | 'kin'
  | 'social'
  | 'teacher_student'
  | 'stranger'
  | 'work'
  | 'civic'
  | 'traditional';

export type FormalityLevel = 'formal' | 'polite' | 'intimate';

export interface HonorificPairItem {
  id: string;
  relation: RelationCategory;
  category: string;
  relationName: string;
  speakerAge: number;
  listenerAge: number;
  speaker: string;
  listener: string;
  politeParticle: string;
  ageRelationText: string;
  contextLevelText: string;
  example: string;
  explanation: string;
  wisdom: string;
  relationNameEn?: string;
  explanationEn?: string;
  wisdomEn?: string;
  listenerGender?: 'male' | 'female' | 'neutral';
  speakerGender?: 'male' | 'female';
}

export const DIALECT_DICTIONARY = dialectData as readonly DialectEntry[];
export const HONORIFIC_PAIRS_20 = honorificData as readonly HonorificPairItem[];
export const CULTURE_CARDS = cultureData as readonly CultureCard[];
export const ROLEPLAY_SCENARIOS = scenarioData as readonly RoleplayScenario[];
export const TONE_REFERENCES = toneData as readonly ToneReference[];
export const TONE_SETS = toneSetsData as readonly ToneSet[];

export const DIALECT_CHAPTERS: readonly DialectChapter[] = [
  unit1Data,
  unit2Data,
  unit3Data,
].map(u => ({
  id: u.id,
  title: u.title,
  titleEn: u.titleEn,
  dialectNotes: (u as { dialectNotes?: string[] }).dialectNotes ?? [],
})).filter(u => u.dialectNotes.length > 0);

const toneById = new Map<ToneId, ToneReference>(
  TONE_REFERENCES.map(t => [t.id, t]),
);

export function getToneReference(id: ToneId): ToneReference {
  const found = toneById.get(id);
  if (!found) {
    throw new Error(`Không có thanh điệu "${id}"`);
  }
  return found;
}

/** Ảnh nhân vật dùng chung khớp `CU_CAST` trong `packages/ui/src/cu/CuIcon.tsx`. */
export const CAST_IMAGES = {
  elder: require('../assets/ba-nam.webp'),
  mai: require('../assets/mai.webp'),
  wave: require('../assets/cutit/cutit-chao.webp'),
  think: require('../assets/cutit/cutit-suy-nghi.webp'),
  coach: require('../assets/cutit/cutit-dong-vien.webp'),
  happy: require('../assets/cutit/cutit-an-mung.webp'),
} as const;

/** Bỏ dấu tiếng Việt + chữ thường để so khớp ("dua" khớp "đũa"). Port từ `packages/content/src/culture/culture.ts`. */
export function foldVietnamese(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

const CULTURE_STOP = new Set([
  'la', 'co', 'khong', 'the', 'nao', 'gi', 'cua', 'va', 'cho', 'khi', 'o', 'nhu',
  'nguoi', 'viet', 'nam', 'minh', 'toi', 'ban', 'a', 'e', 'nhe', 'sao', 'vay',
  'what', 'how', 'why', 'when', 'can', 'should', 'do', 'does', 'is', 'are', 'you',
  'your', 'to', 'in', 'of', 'on', 'for', 'and', 'it', 'at', 'with', 'my', 'be',
  'there', 'any', 'about', 'vietnamese', 'vietnam', 'people', 'okay', 'ok',
]);

function cultureTokens(s: string): string[] {
  return foldVietnamese(s)
    .split(/[^a-z0-9]+/)
    .filter(t => t.length > 1 && !CULTURE_STOP.has(t));
}

/** Truy hồi thẻ văn hóa khớp câu hỏi. Port từ `packages/content/src/culture/culture.ts`. */
export function searchCulture(query: string, limit = 3): CultureCard[] {
  const q = cultureTokens(query);
  if (q.length === 0) return [];
  const bigrams = q.slice(1).map((t, i) => `${q[i]} ${t}`);
  const scored = CULTURE_CARDS.map(card => {
    const title = foldVietnamese(`${card.title} ${card.titleEn}`);
    const body = foldVietnamese(
      `${card.category} ${card.content} ${card.categoryEn} ${card.contentEn}`,
    );
    let score = 0;
    for (const token of q) {
      if (title.includes(token)) score += 2;
      else if (body.includes(token)) score += 1;
    }
    for (const b of bigrams) {
      if (title.includes(b) || body.includes(b)) score += 2;
    }
    return { card, score };
  });
  return scored
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(s => s.card);
}

/** Thông báo trung thực khi máy chưa nối bộ đọc giọng nói TTS trên React Native. */
export function notifyNoTts(text: string): void {
  Alert.alert(
    'Phát âm thanh',
    `Bản React Native chưa nối bộ đọc giọng nói. Nội dung mẫu: “${text}”.`,
    [{ text: 'Đóng' }],
  );
}
