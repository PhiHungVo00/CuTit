import { createHash, randomInt } from 'node:crypto';
import { desc } from 'drizzle-orm';
import { checkSentenceOrder, type SentenceItem } from '@vietlearning/contracts/a8';
import { ContentBundleSchema, ContentManifestSchema } from '@vietlearning/contracts/course';
import { schema } from '../../../db/client.js';
import { splitPacks, stableStringify } from '../../content/publish.js';
import type { Tx } from '../blocks.js';

type Question = { prompt: string; options: string[] } & (
  | { kind: 'meaning'; correct: number }
  | { kind: 'build'; sentence: SentenceItem }
);
export type Plan = { questions: Question[]; steps: number[] };
const hash = (data: unknown) => createHash('sha256').update(stableStringify(data)).digest('hex');

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; --i) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function required(condition: unknown): asserts condition {
  if (!condition) throw Error('unavailable');
}

const permutation = (order: number[], count: number) =>
  order.length === count && new Set(order).size === count && order.every(i => Number.isInteger(i) && i >= 0 && i < count);

/** Không dùng bộ nhớ nội dung của tiến trình: phiên phải gắn với bản đã phát hành trong DB. */
export async function pin(tx: Tx, lessonId: string, now: Date) {
  const r = schema.contentReleases;
  const [row] = await tx.select({ release: r.version, published: r.publishedAt, snapshot: r.snapshot, manifest: r.manifest })
    .from(r).orderBy(desc(r.version)).limit(1);
  required(row && row.published <= now);
  const bundle = ContentBundleSchema.safeParse(row.snapshot);
  const manifest = ContentManifestSchema.safeParse(row.manifest);
  required(bundle.success && manifest.success && manifest.data.version === row.release);
  required(Date.parse(manifest.data.publishedAt) === row.published.getTime());
  const data = bundle.data;
  const matches = data.course.units.flatMap(unit => unit.lessons.filter(l => l.id === lessonId).map(lesson => ({ unit, lesson })));
  required(matches.length === 1);
  const { unit, lesson } = matches[0];
  const pack = manifest.data.units[unit.id];
  required(unit.reviewed && pack && Object.hasOwn(pack.lessons, lessonId));
  required(lesson.roleplay === undefined && lesson.exercises.length > 0 && lesson.exercises.length <= 32);
  const packs = splitPacks(data);
  const selected = packs.units.get(unit.id);
  const shared = manifest.data.shared.hash;
  required(selected && hash(selected) === pack.hash && hash(packs.shared) === shared);

  // Chỉ lấy từ gói đã đối chiếu; không dùng từ chưa duyệt làm phương án nhiễu.
  const ids = new Set(lesson.exercises.flatMap(ref => ref.type === 'meaning' ? [ref.word] : []));
  const words = [...(selected.items.words ?? []), ...(packs.shared.words ?? [])].filter(w => ids.has(w.id));
  required(words.length === ids.size && words.every(w => w.reviewed && w.vi.trim() && w.en.trim()));
  if (ids.size) {
    required(words.length >= 4);
    for (const key of ['vi', 'en'] as const) {
      required(new Set(words.map(w => w[key].normalize('NFC').trim().toLowerCase())).size === words.length);
    }
  }
  const questions = lesson.exercises.map((ref): Question => {
    if (ref.type === 'meaning') {
      const word = words.find(w => w.id === ref.word);
      required(word);
      const [from, to] = ref.dir === 'vi-en' ? ['vi', 'en'] as const : ['en', 'vi'] as const;
      const distractors = shuffle(words.filter(w => w.id !== word.id)).slice(0, 3);
      const options = shuffle([word, ...distractors].map(w => w[to]));
      return { kind: 'meaning', prompt: word[from], options, correct: options.indexOf(word[to]) };
    }
    required(ref.type === 'build');
    const sentences = [...(selected.items.sentences ?? []), ...(packs.shared.sentences ?? [])].filter(s => s.id === ref.sentence);
    const s = sentences[0];
    required(sentences.length === 1 && s.reviewed && s.translation.trim());
    const options = s.tokens.map(t => t.text);
    required(options.length >= 2 && options.length <= 32 && options.every(o => o.trim()));
    required(s.accepted.length && s.accepted.every(order => permutation(order, options.length)));
    const sentence = { id: s.id, tokens: s.tokens, accepted: s.accepted } as SentenceItem;
    return { kind: 'build', prompt: s.translation, options: shuffle(options), sentence };
  });
  const fingerprint = hash([row.release, lessonId, pack.hash, shared]);
  return { release: row.release, fingerprint, plan: { questions, steps: questions.map((_, i) => i) } };
}

export function grade(q: Question, answer: number | number[]): boolean {
  if (q.kind === 'meaning') {
    if (typeof answer !== 'number' || answer < 0 || answer >= q.options.length) throw Error('invalid');
    return q.correct === answer;
  }
  if (!Array.isArray(answer) || !permutation(answer, q.options.length)) throw Error('invalid');
  return checkSentenceOrder(q.sentence, answer.map(i => q.options[i])).valid;
}
