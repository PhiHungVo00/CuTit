import { DIALECT_DICTIONARY, lessonDialectEntry, localizeText, type Dialect } from '../dialects/dialectMap.js';
import { HONORIFIC_PAIRS_20, lessonHonorificPair } from '../honorifics/HonorificInterpreter.js';
import type { ContentBundle } from '../source.js';
import { withBundledKeyOrder, withPublished } from '../withPublished.js';
import type { ExerciseRef } from './course.js';

/**
 * Ràng buộc đúng đề đang làm, kể cả khi máy đang dùng gói cài sẵn hoặc chờ áp dụng gói mới.
 * Mảng cố định để không phụ thuộc thứ tự khóa JSON. Không có câu trả lời của người học.
 * Bỏ thẻ dạy: app có thể chèn thêm thẻ này; chúng không cho điểm và không đổi thứ tự câu hỏi.
 */
export async function verifiedXpDigest(
  refs: readonly ExerciseRef[],
  dialect: Dialect,
  data: {
    words: Readonly<ContentBundle['words']>;
    sentences: Readonly<ContentBundle['sentences']>;
    situations: Readonly<ContentBundle['situations']>;
    stories: Readonly<ContentBundle['stories']>;
    honorificPairs?: Readonly<NonNullable<ContentBundle['honorificPairs']>>;
    dialectEntries?: Readonly<NonNullable<ContentBundle['dialectEntries']>>;
    deprecatedLearnerIds?: ContentBundle['deprecatedLearnerIds'];
  },
  // RN/Hermes dùng SHA-256 của native-compatible JS với đúng UTF-8 đầu vào.
  hashText?: (canonical: string) => string | Promise<string>
): Promise<string> {
  const honorificPairs = withPublished(HONORIFIC_PAIRS_20, data.honorificPairs, data.deprecatedLearnerIds?.honorificPairs);
  const dialectEntries = withPublished(DIALECT_DICTIONARY, data.dialectEntries, data.deprecatedLearnerIds?.dialectEntries);
  const loc = (text: string) => localizeText(text, dialect, dialectEntries);
  const questions = refs.filter(r => r.type !== 'teach' && r.type !== 'trace' && r.type !== 'traceLetter').map(r => {
    if (r.type === 'meaning' || r.type === 'listen') {
      const w = data.words.find(row => row.id === r.word);
      return [r.type, r.type === 'meaning' ? r.dir : null, r.word, w?.vi, w?.en, w && loc(w.vi), w?.reviewed];
    }
    if (r.type === 'fill' || r.type === 'build' || r.type === 'speak') {
      const s = data.sentences.find(row => row.id === r.sentence);
      return [r.type, r.sentence, r.type === 'fill' ? r.blank : null, s?.translation, s?.reviewed,
        s?.tokens.map(t => [t.text, loc(t.text), t.tag]), s?.accepted];
    }
    if (r.type === 'pronoun') return [r.type, r.pair, withBundledKeyOrder(HONORIFIC_PAIRS_20, lessonHonorificPair(honorificPairs, r.pair))];
    if (r.type === 'dialect') return [r.type, r.entry, r.region, withBundledKeyOrder(DIALECT_DICTIONARY, lessonDialectEntry(dialectEntries, r.entry, r.region))];
    if (r.type === 'tone') return [r.type, r.tone, r.word];
    if (r.type === 'situation') {
      const a = data.situations.find(x => x.id === r.situation);
      return [r.type, r.situation, a?.reviewed, a?.scene, a?.a6.speaker, a?.a6.listener];
    }
    if (r.type === 'story') {
      const a = data.stories.find(x => x.id === r.story);
      return [r.type, r.story, a?.reviewed, a?.lines.map(l => l.text), a?.questions.map(q => [q.q, q.answer, q.distractors])];
    }
    return null;
  });
  const canonical = JSON.stringify([dialect, questions]);
  if (hashText) return hashText(canonical);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}
