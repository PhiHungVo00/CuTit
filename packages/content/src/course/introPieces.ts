import type { Syllable } from './course.js';
import { getIntroOrder } from './intro.js';
import { findLetter, findSyllable, getLetters, getRimes, getSyllables } from '../source.js';

export function introToneSiblings(id: string): string[] {
  const target = findSyllable(id);
  if (!target) return [];
  const text = target.text.normalize('NFC');
  const siblings = getSyllables()
    .filter((entry) => entry.onset === target.onset && entry.rime === target.rime && entry.tone !== target.tone)
    .map((entry) => entry.text.normalize('NFC'))
    .filter((entry) => entry !== text);
  return [...new Set(siblings)];
}

/** Mảnh đã học trước lần ghép trong bài hiện tại; khi ôn ngoài bài dùng lần ghép đầu tiên
 *  mà trước đó đã dạy ít nhất một chữ phụ âm (nếu không có thì dùng lần ghép đầu).
 *  Khi chưa dạy chữ phụ âm nào ở một lần ghép, lấy thêm âm đầu từ các tiếng đã dạy trước đó. */
export function introPieceIds({ id, onset, rime }: Syllable, lessonId?: string): { onsets: string[]; rimes: string[] } {
  const { targets, assemblies, reviewAssemblies, lessonAssemblies, taughtSyllableOnsets } = getIntroOrder();
  const rimeKind = rime.startsWith('l') ? 'letter' : 'rime';
  const lessonLimit = lessonId === undefined ? undefined : lessonAssemblies.get(`${lessonId}:${id}`);
  const firstAssembly = assemblies.get(id);
  const limit = lessonLimit ?? reviewAssemblies.get(id) ?? firstAssembly ?? Math.max(
    targets.get(`letter:${onset}`)?.position ?? -Infinity,
    targets.get(`${rimeKind}:${rime}`)?.position ?? -Infinity,
  );
  const learned = (kind: 'letter' | 'rime', piece: string) => (targets.get(`${kind}:${piece}`)?.position ?? Infinity) < limit;
  const letters = getLetters();
  const hasTaughtConsonant = letters.some((letter) => letter.kind !== 'vowel' && learned('letter', letter.id));
  const useTaughtSyllableOnsets = !hasTaughtConsonant && (lessonLimit !== undefined || firstAssembly !== undefined);
  const distractorOnsets = useTaughtSyllableOnsets
    ? letters
      .filter((letter) => letter.kind !== 'vowel' && letter.id !== onset && (taughtSyllableOnsets.get(letter.id) ?? Infinity) < limit)
      .map((letter) => letter.id)
    : letters
      .filter((letter) => letter.kind !== 'vowel' && letter.id !== onset && learned('letter', letter.id))
      .map((letter) => letter.id);

  return {
    onsets: [
      ...distractorOnsets,
      ...(onset === null ? [] : [onset]),
    ],
    rimes: [
      ...letters.filter((letter) => letter.kind === 'vowel' && letter.id !== rime && learned('letter', letter.id)).map((letter) => letter.id),
      ...getRimes().filter((entry) => entry.id !== rime && learned('rime', entry.id)).map((entry) => entry.id),
      rime,
    ],
  };
}

const spellingGroups = [['c', 'k', 'q'], ['g', 'gh'], ['ng', 'ngh']];

export function introSpellingTwins(onsetId: string): string[] {
  const onset = findLetter(onsetId);
  if (!onset) return [];
  const group = spellingGroups.find((glyphs) => glyphs.includes(onset.glyph));
  if (!group) return [];
  return getLetters().filter((letter) => letter.id !== onsetId && group.includes(letter.glyph)).map(({ id }) => id);
}
