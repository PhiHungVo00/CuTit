import type { z } from 'zod';
import type { DrillGenerateRequestSchema, DrillGradeResponseSchema, DrillItemSchema } from '@vietlearning/contracts';

type DrillType = z.infer<typeof DrillGenerateRequestSchema>['type'];
type DrillItem = z.infer<typeof DrillItemSchema>;
type DrillGrade = z.infer<typeof DrillGradeResponseSchema>;
export interface DrillWord { id: string; vi: string; en: string; note?: string; reviewed?: boolean }

const CHOICES = 4;
const SERVER_TYPES = ['quiz', 'fill'] as const;
type ServerDrillType = (typeof SERVER_TYPES)[number];
const DRILL_ID = /^(quiz|fill):([\w-]{1,64})$/;

/** Bài nghe, đọc lại cần âm thanh và micro trên máy; ghép câu có `/v1/sentence/check`. Máy chủ chỉ ra đề chữ. */
export const isServerDrillType = (type: DrillType): type is ServerDrillType => (SERVER_TYPES as readonly string[]).includes(type);

const fold = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Bỏ từ chưa duyệt và mọi từ trùng chữ hoặc trùng nghĩa: hai lựa chọn cùng đúng thì không chấm được. */
function drillPool(words: readonly DrillWord[]): DrillWord[] {
  const counts = new Map<string, number>();
  const usable = words.filter((w) => w.reviewed === true && fold(w.vi) && fold(w.en));
  for (const w of usable) for (const key of [`vi:${fold(w.vi)}`, `en:${fold(w.en)}`]) counts.set(key, (counts.get(key) ?? 0) + 1);
  return usable.filter((w) => counts.get(`vi:${fold(w.vi)}`) === 1 && counts.get(`en:${fold(w.en)}`) === 1);
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let n = out.length - 1; n > 0; n--) {
    const i = Math.floor(random() * (n + 1));
    [out[n], out[i]] = [out[i]!, out[n]!];
  }
  return out;
}

const explain = (w: DrillWord) => `“${w.vi}” nghĩa là “${w.en}”.${w.note ? ` ${w.note}` : ''}`;

/** Đề lấy từ kho từ đã duyệt. Mã đề chứa loại và mã từ nên lúc chấm không cần lưu phiên. */
export function buildDrills(words: readonly DrillWord[], type: ServerDrillType, count: number, random: () => number = Math.random): DrillItem[] {
  const pool = drillPool(words);
  if (type === 'quiz' && pool.length < CHOICES) return [];
  return shuffled(pool, random).slice(0, count).map((w) => {
    const base = { id: `${type}:${w.id}`, type, explanation: explain(w) };
    if (type === 'fill') return { ...base, question: `Viết bằng tiếng Việt: “${w.en}”` };
    const options = shuffled([w, ...shuffled(pool.filter((x) => x !== w), random).slice(0, CHOICES - 1)], random).map((x) => x.en);
    return { ...base, question: `“${w.vi}” nghĩa là gì?`, options, correctIndex: options.indexOf(w.en) };
  });
}

/** `null` = mã đề không có trong kho đang phát hành. */
export function gradeDrill(words: readonly DrillWord[], drillId: string, userAnswer: string): DrillGrade | null {
  const [, type, wordId] = DRILL_ID.exec(drillId) ?? [];
  const word = wordId ? drillPool(words).find((w) => w.id === wordId) : undefined;
  if (!word) return null;
  const expected = type === 'fill' ? word.vi : word.en;
  const correct = fold(userAnswer) === fold(expected);
  return { correct, feedback: correct ? 'Đúng rồi!' : `Chưa đúng. Đáp án là “${expected}”.`, explanation: explain(word) };
}
