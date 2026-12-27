import { createHash } from 'node:crypto';
import { desc, eq, lte } from 'drizzle-orm';
import { diligenceDigest, isDiligenceQuestion, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, lessonDialectEntry, lessonHonorificPair, localizeText, withPublished } from '@vietlearning/content';
import { checkSentenceOrder, type SentenceItem } from '@vietlearning/contracts/a8';
import type { FinishRun } from '@vietlearning/contracts/api/diligence';
import { ContentBundleSchema, ContentManifestSchema } from '@vietlearning/contracts/course';
import { schema, type Db } from '../../db/client.js';
import { splitPacks, stableStringify } from '../content/publish.js';

type Answer = FinishRun['answers'][number];
type Question = (answer: Answer) => boolean | undefined;
const RECENT_RELEASE_LIMIT = 10;
const hash = (data: unknown) => createHash('sha256').update(stableStringify(data)).digest('hex');
const permutation = (order: number[], count: number) =>
  order.length === count && new Set(order).size === count && order.every(i => Number.isInteger(i) && i >= 0 && i < count);
function choice(correct: string | undefined, allowed: string[]): Question | null {
  if (!correct?.trim() || !allowed.includes(correct)) return null;
  return answer => typeof answer === 'string' && allowed.includes(answer) ? answer === correct : undefined;
}

/** Chỉ chấm trọn bộ câu hỏi của bản phát hành đã duyệt. Không tin điểm, cờ đúng/sai hay đồng hồ thiết bị. */
export async function gradingPlan(db: Db, target: string, dialect: string, now: Date, version?: number) {
  if (dialect !== 'north' && dialect !== 'central' && dialect !== 'south') return null;
  const r = schema.contentReleases;
  const [row] = await db.select().from(r)
    .where(version !== undefined ? eq(r.version, version) : lte(r.publishedAt, now))
    .orderBy(desc(r.version)).limit(1);
  if (!row || row.publishedAt > now) return null;
  const bundle = ContentBundleSchema.safeParse(row.snapshot);
  const manifest = ContentManifestSchema.safeParse(row.manifest);
  if (!bundle.success || !manifest.success || manifest.data.version !== row.version ||
      Date.parse(manifest.data.publishedAt) !== row.publishedAt.getTime()) return null;
  const data = bundle.data;
  const honorificPairs = withPublished(HONORIFIC_PAIRS_20, data.honorificPairs, data.deprecatedLearnerIds?.honorificPairs);
  const dialectEntries = withPublished(DIALECT_DICTIONARY, data.dialectEntries, data.deprecatedLearnerIds?.dialectEntries);
  const loc = (text: string) => localizeText(text, dialect, dialectEntries);
  const units = data.course.units.filter(u => u.lessons.some(l => l.id === target));
  const unit = units[0];
  if (units.length !== 1 || !unit?.reviewed) return null;
  const pack = manifest.data.units[unit.id];
  const packs = splitPacks(data);
  const selected = packs.units.get(unit.id);
  if (!pack || !selected || hash(selected) !== pack.hash || hash(packs.shared) !== manifest.data.shared.hash) return null;
  const lesson = unit.lessons.find(l => l.id === target);
  if (!lesson || lesson.roleplay || !Object.hasOwn(pack.lessons, target)) return null;
  const refs = lesson.exercises.filter(isDiligenceQuestion);
  if (!refs?.length || refs.length > 32) return null;
  const questions: Question[] = [];
  for (const ref of refs) {
    let q: Question | null = null;
    if (ref.type === 'meaning') {
      const label = (w: typeof data.words[number]) => ref.dir === 'vi-en' ? w.en : loc(w.vi);
      const w = data.words.find(w => w.id === ref.word && w.reviewed);
      if (w) q = choice(label(w), data.words.map(label));
    } else if (ref.type === 'fill' || ref.type === 'build') {
      const s = data.sentences.find(s => s.id === ref.sentence && s.reviewed);
      if (!s || s.tokens.length < 2 || s.tokens.length > 32 || !s.accepted.length ||
          !s.accepted.every(order => permutation(order, s.tokens.length))) return null;
      if (ref.type === 'fill') {
        const t = s.tokens[ref.blank];
        if (t) q = choice(loc(t.text), data.sentences.flatMap(x => x.tokens.filter(k => k.tag === t.tag).map(k => loc(k.text))));
      } else {
        const sentence = { ...s, tokens: s.tokens.map(t => ({ ...t, text: loc(t.text) })) } as SentenceItem;
        q = a => Array.isArray(a) && permutation(a, sentence.tokens.length)
          ? checkSentenceOrder(sentence, a.map(i => sentence.tokens[i]!.text)).valid : undefined;
      }
    } else if (ref.type === 'pronoun') {
      const pair = lessonHonorificPair(honorificPairs, ref.pair);
      q = choice(pair?.speaker, [...HONORIFIC_PAIRS_20, ...honorificPairs].flatMap(x => [x.speaker, x.listener]));
    } else if (ref.type === 'dialect') {
      const word = lessonDialectEntry(dialectEntries, ref.entry, ref.region);
      if (word?.reviewed && word.north !== word[ref.region])
        q = choice(word[ref.region], [...DIALECT_DICTIONARY, ...dialectEntries].flatMap(x => [x[ref.region], x.north]));
    }
    if (!q) return null; // bài hỗn hợp, thiếu hoặc chưa duyệt
    questions.push(q);
  }
  return { version: row.version, questions, contentHash: await diligenceDigest(refs, dialect, data) };
}

/** Ưu tiên bản phát hành mới nhất; nếu máy người học vẫn dùng gói cũ gần đây thì khớp đúng bản đó (giới hạn 10 bản). */
export async function gradingPlanForHash(db: Db, target: string, dialect: string, contentHash: string, now: Date) {
  const latest = await gradingPlan(db, target, dialect, now);
  if (latest?.contentHash === contentHash) return latest;
  const r = schema.contentReleases;
  const recent = await db.select({ version: r.version }).from(r)
    .where(lte(r.publishedAt, now))
    .orderBy(desc(r.version))
    .limit(RECENT_RELEASE_LIMIT);
  for (const { version } of recent) {
    if (latest && version === latest.version) continue;
    const plan = await gradingPlan(db, target, dialect, now, version);
    if (plan?.contentHash === contentHash) return plan;
  }
  return null;
}

/**
 * Xác nhận mỗi câu trong đề có đúng một đáp án đầu, đúng hình thức trong bộ đề.
 * Không dùng mức độ chính xác để quyết định có học đủ hay không.
 */
export function completeAnswers(questions: Question[], answers: Answer[]) {
  return answers.length === questions.length && answers.every((a, i) => questions[i]?.(a) !== undefined);
}
