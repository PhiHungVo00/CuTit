import { createHash } from 'node:crypto';
import { desc, eq, lte } from 'drizzle-orm';
import { verifiedXpDigest, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, lessonDialectEntry, lessonHonorificPair, localizeText, sentenceText, withPublished } from '@vietlearning/content';
import { checkSentenceOrder, type SentenceItem } from '@vietlearning/contracts/a8';
import type { FinishRun } from '@vietlearning/contracts/api/verifiedXp';
import type { XpQuestion } from './verifiedXpPlan.js';
import { ContentBundleSchema, ContentManifestSchema } from '@vietlearning/contracts/course';
import { schema, type Db } from '../../db/client.js';
import { splitPacks, stableStringify } from '../content/publish.js';

type Answer = FinishRun['answers'][number];
type Grade = (answer: NonNullable<Answer>) => boolean | undefined;
const RECENT_RELEASE_LIMIT = 10;
const firstTerm = (s: string) => s.split('/')[0].trim();
const pairLabel = (p: { speaker: string; listener: string }) => firstTerm(p.speaker) + ' – ' + firstTerm(p.listener);
const hash = (data: unknown) => createHash('sha256').update(stableStringify(data)).digest('hex');
const permutation = (order: number[], count: number) =>
  order.length === count && new Set(order).size === count && order.every(i => Number.isInteger(i) && i >= 0 && i < count);
function choice(correct: string | undefined, allowed: string[]): Grade | null {
  if (!correct?.trim() || !allowed.includes(correct)) return null;
  return answer => typeof answer === 'string' && allowed.includes(answer) ? answer === correct : undefined;
}

/** Chỉ chấm trọn bộ câu hỏi của bản phát hành đã duyệt. Không tin điểm, cờ đúng/sai hay đồng hồ thiết bị. */
export async function gradingPlan(db: Db, kind: string, target: string, dialect: string, now: Date, version?: number) {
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
  const units = data.course.units.filter(u => kind === 'test' ? u.id === target : u.lessons.some(l => l.id === target));
  const unit = units[0];
  // Nhập môn không tính XP kiểm chứng, kể cả bài đọc đoạn (dạng story vốn chấm được).
  if (units.length !== 1 || !unit?.reviewed || unit.group === 'intro') return null;
  const pack = manifest.data.units[unit.id];
  const packs = splitPacks(data);
  const selected = packs.units.get(unit.id);
  if (!pack || !selected || hash(selected) !== pack.hash || hash(packs.shared) !== manifest.data.shared.hash) return null;
  const lesson = unit.lessons.find(l => l.id === target);
  if (kind === 'lesson' && (!lesson || lesson.roleplay || !Object.hasOwn(pack.lessons, target))) return null;
  const refs = (kind === 'test' ? unit.testOut : lesson?.exercises)?.filter(ref => ref.type !== 'teach' && ref.type !== 'trace');
  if (!refs?.length || refs.length > 32) return null;
  const questions: XpQuestion[] = [];
  for (const ref of refs) {
    let q: Grade | null = null;
    if (ref.type === 'meaning' || ref.type === 'listen') {
      const label = (w: typeof data.words[number]) => ref.type === 'meaning' && ref.dir === 'vi-en' ? w.en : loc(w.vi);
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
    if (ref.type === 'situation') {
      const item = data.situations.find(x => x.id === ref.situation && x.reviewed);
      if (item) q = choice(pairLabel(item.a6), [pairLabel(item.a6), ...[...HONORIFIC_PAIRS_20, ...honorificPairs].map(pairLabel)]);
    } else if (ref.type === 'story') {
      const item = data.stories.find(x => x.id === ref.story && x.reviewed);
      if (item?.questions.length) q = a => {
        if (typeof a !== 'object' || !('story' in a) || a.story.length !== item.questions.length) return undefined;
        let correct = 0;
        for (const [i, question] of item.questions.entries()) {
          const answer = loc(question.answer);
          if (a.story[i] === answer) correct++;
          else if (!question.distractors.map(loc).includes(a.story[i]!)) return undefined;
        }
        return correct >= Math.ceil(item.questions.length * 2 / 3);
      };
    } else if (ref.type === 'speak') {
      const item = data.sentences.find(x => x.id === ref.sentence && x.reviewed);
      if (!item) return null;
      questions.push({ kind: 'speak', text: loc(sentenceText(item)) });
      continue;
    } else if (ref.type === 'tone') {
      questions.push({ kind: 'tone', tone: ref.tone });
      continue;
    }
    if (!q) return null;
    questions.push({ kind: 'objective', grade: q });
  }
  return { version: row.version, questions, contentHash: await verifiedXpDigest(refs, dialect, data) };
}

/** Ưu tiên bản phát hành mới nhất; nếu máy người học vẫn dùng gói cũ gần đây thì khớp đúng bản đó (giới hạn 10 bản). */
export async function gradingPlanForHash(db: Db, kind: string, target: string, dialect: string, contentHash: string, now: Date) {
  const latest = await gradingPlan(db, kind, target, dialect, now);
  if (latest?.contentHash === contentHash) return latest;
  const r = schema.contentReleases;
  const recent = await db.select({ version: r.version }).from(r)
    .where(lte(r.publishedAt, now))
    .orderBy(desc(r.version))
    .limit(RECENT_RELEASE_LIMIT);
  for (const { version } of recent) {
    if (latest && version === latest.version) continue;
    const plan = await gradingPlan(db, kind, target, dialect, now, version);
    if (plan?.contentHash === contentHash) return plan;
  }
  return null;
}
