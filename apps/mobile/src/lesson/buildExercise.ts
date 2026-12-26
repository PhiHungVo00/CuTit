/**
 * Dựng bài tập cụ thể từ `ExerciseRef` (port từ `packages/exercises/src/build.ts`
 * và `apps/mfe-path/src/review/reviewModel.ts` + `teachCards.ts`).
 * Xác định theo seed để cùng bài + cùng seed => cùng đề & thứ tự đáp án.
 */
import {
  COURSE,
  DIALECT_ENTRIES,
  HONORIFIC_PAIRS,
  LETTERS,
  SYLLABLES,
  WORDS,
  SENTENCES,
  findLetter,
  findRime,
  findSentence,
  findSituation,
  findSyllable,
  findTeachContent,
  findWord,
  getTone,
  introChoicePools,
  introToneSiblings,
  isIntroUnit,
  rimeText,
  sentenceText,
  type ExerciseRef,
  type Lesson,
  type SentenceBank,
  type TeachTarget,
  type ToneId,
} from './contentData';
import { refKey } from './lessonSession';

export interface ExerciseResult {
  key: string;
  correct: boolean;
  skipped: boolean;
  quality: number;
  answer: string;
  selected?: string;
  score?: number;
  tone?: ToneId;
  front?: string;
}

export type ExerciseItem =
  | {
      kind: 'teach';
      key: string;
      text: string;
      sound?: string;
      meaning?: string;
      note?: string;
      image?: string;
      syllableInfo?: string;
    }
  | {
      kind: 'choice';
      key: string;
      variant:
        | 'meaning'
        | 'listen'
        | 'fill'
        | 'pronoun'
        | 'dialect'
        | 'situation'
        | 'pickImage'
        | 'listenPick';
      prompt: string;
      display?: string;
      hint?: string;
      speak?: string;
      options: string[];
      answer: string;
      explanation: string;
    }
  | {
      kind: 'tone';
      key: string;
      prompt: string;
      tone: ToneId;
      word: string;
    }
  | {
      kind: 'build';
      key: string;
      prompt: string;
      sentence: SentenceBank;
    }
  | {
      kind: 'assemble';
      key: string;
      prompt: string;
      text: string;
      onset: string | null;
      rime: string;
      tone: ToneId;
      onsets: string[];
      rimes: string[];
      tones: ToneId[];
    }
  | {
      kind: 'unsupported';
      key: string;
      originalType: 'speak' | 'story';
      prompt: string;
      text: string;
      hint?: string;
    };

export const KIND_LABELS: Record<string, string> = {
  meaning: 'Nghĩa của từ',
  listen: 'Nghe chọn',
  fill: 'Điền từ',
  pronoun: 'Xưng hô',
  dialect: 'Từ theo miền',
  build: 'Ghép câu',
  tone: 'Luyện thanh',
  speak: 'Nói lại câu',
  situation: 'Xưng hô theo tình huống',
  story: 'Truyện ngắn',
  teach: 'Học trước',
  assemble: 'Ghép tiếng',
  pickImage: 'Nhìn tranh',
  listenPick: 'Nghe chọn',
};

export function seedOf(text: string): number {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 2147483647;
  return h;
}

export function rng(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) % 2147483646 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function shuffle<T>(arr: readonly T[], r: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const norm = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('vi');

const SOUND_GROUPS = [
  ['i', 'y'],
  ['c', 'k', 'q'],
  ['g', 'gh'],
  ['ng', 'ngh'],
  ['d', 'gi', 'r'],
  ['s', 'x'],
  ['ch', 'tr'],
];

const soundOf = (glyph: string) =>
  SOUND_GROUPS.find(group => group.includes(glyph))?.[0] ?? glyph;

function introSoundKey(kind: TeachTarget['kind']): (text: string) => string {
  if (kind === 'letter') return text => soundOf(norm(text));
  if (kind !== 'syllable') return norm;
  const byText = new Map(SYLLABLES.map(s => [norm(s.text), s]));
  return text => {
    const n = norm(text);
    const syl = byText.get(n);
    if (!syl) return n;
    return [
      syl.onset ? soundOf(findLetter(syl.onset)?.glyph ?? syl.onset) : '',
      norm(rimeText(syl.rime) ?? syl.rime),
      syl.tone,
    ].join(':');
  };
}

function options(
  answer: string,
  pool: readonly string[],
  n: number,
  r: () => number,
  prioritizedPools: readonly string[][] = [],
  optionKey = norm,
): string[] {
  const seen = new Set([optionKey(answer)]);
  const distractors: string[] = [];
  const merged = [
    ...prioritizedPools.flatMap(g => shuffle(g, r)),
    ...shuffle(pool, r),
  ];
  for (const p of merged) {
    if (distractors.length >= n - 1) break;
    const key = optionKey(p);
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(p);
  }
  return shuffle([answer, ...distractors], r);
}

const numericId = (id: string) => Number(id.slice(1));

function nearWords(id: string, count = 8) {
  const n = numericId(id);
  return WORDS.filter(w => w.id !== id)
    .sort((a, b) => Math.abs(numericId(a.id) - n) - Math.abs(numericId(b.id) - n))
    .slice(0, count);
}

function* introFallback(kind: TeachTarget['kind']): Iterable<string> {
  for (const unit of COURSE.units) {
    if (!isIntroUnit(unit)) continue;
    for (const lesson of unit.lessons) {
      for (const ref of lesson.exercises) {
        if (!('target' in ref) || ref.target.kind !== kind) continue;
        const content = findTeachContent(ref.target);
        if (content) yield content.text;
      }
    }
  }
}

export function toneName(id: ToneId): string {
  return (getTone(id)?.name ?? id).toLowerCase();
}

function buildTeach(target: TeachTarget, key: string): Extract<ExerciseItem, { kind: 'teach' }> {
  const content = findTeachContent(target);
  if (!content) {
    return { kind: 'teach', key, text: target.id };
  }
  let syllableInfo: string | undefined;
  if (target.kind === 'syllable') {
    const syl = findSyllable(target.id);
    if (syl) {
      const onset = syl.onset ? findLetter(syl.onset)?.glyph : undefined;
      const rime = rimeText(syl.rime);
      if (rime) {
        const tone = toneName(syl.tone).replace(/^thanh /, '');
        syllableInfo = `${onset ? `${onset} + ${rime}` : rime} + ${tone}`;
      }
    }
  }
  return {
    kind: 'teach',
    key,
    text: content.text,
    sound: content.sound ?? content.text,
    meaning: content.meaning,
    note: content.note,
    image: content.image,
    syllableInfo,
  };
}

function buildIntroChoice(
  ref: Extract<ExerciseRef, { type: 'pickImage' | 'listenPick' }>,
  key: string,
  choices: number,
  r: () => number,
): ExerciseItem {
  const { kind, id } = ref.target;
  const card = buildTeach(ref.target, key);
  const pools =
    kind === 'word'
      ? [nearWords(id).map(w => w.vi)]
      : introChoicePools({ kind, id });
  if (ref.type === 'listenPick' && kind === 'syllable') {
    pools.unshift(introToneSiblings(id));
  }
  const soundKey = introSoundKey(kind);
  const answerSound = soundKey(card.text);
  const eligiblePools =
    ref.type === 'pickImage' && kind === 'syllable'
      ? pools.map(g => g.filter(text => soundKey(text) !== answerSound))
      : pools;
  const pool = eligiblePools.pop() ?? [];
  let selected = options(card.text, pool, choices, r, eligiblePools, soundKey);
  const minimum = Math.min(3, choices);
  if (selected.length < minimum) {
    const seen = new Set(selected.map(soundKey));
    for (const text of introFallback(kind)) {
      const cand = soundKey(text);
      if (seen.has(cand) || cand === answerSound) continue;
      seen.add(cand);
      selected.push(text);
      if (selected.length === minimum) break;
    }
    selected = shuffle(selected, r);
  }
  // Trong bản RN chưa gói ảnh content/media nên pickImage tự động chuyển về dạng nghe chọn (giống web khi !image).
  return {
    kind: 'choice',
    key,
    variant: ref.type === 'pickImage' ? 'pickImage' : 'listenPick',
    prompt: 'Nghe và chọn',
    speak: card.sound,
    options: selected,
    answer: card.text,
    explanation: card.meaning ?? card.note ?? '',
  };
}

const REGION_VI: Record<'central' | 'south', string> = {
  central: 'Trung',
  south: 'Nam',
};

const firstTerm = (s: string) => s.split('/')[0].trim();
const pairLabel = (speaker: string, listener: string) =>
  `${firstTerm(speaker)} – ${firstTerm(listener)}`;

function pronounDistractors(answer: string, listener: string): string[] {
  const listeners = new Set(listener.split('/').map(norm));
  const sameListener = HONORIFIC_PAIRS.filter(x =>
    x.listener.split('/').some(l => listeners.has(norm(l))),
  ).map(x => norm(x.speaker));
  const kin = ['cháu', 'con'].includes(norm(answer)) ? ['cháu', 'con'] : [];
  const banned = new Set([...sameListener, ...kin, 'tôi']);
  return HONORIFIC_PAIRS.map(x => x.speaker).filter(sp => !banned.has(norm(sp)));
}

function situationDistractors(speaker: string, listener: string): string[] {
  const peers = new Set(['mình – bạn', 'tớ – cậu']);
  const answer = pairLabel(speaker, listener);
  const out = new Set<string>();
  for (const p of HONORIFIC_PAIRS) {
    const sp = norm(firstTerm(p.speaker));
    const li = norm(firstTerm(p.listener));
    const label = pairLabel(p.speaker, p.listener);
    if (sp === norm(speaker) || li === norm(listener) || sp === 'tôi') continue;
    if (norm(speaker) === 'cháu' && sp === 'con') continue;
    if (peers.has(answer) && peers.has(label)) continue;
    out.add(label);
  }
  return [...out];
}

export function buildItem(
  ref: ExerciseRef,
  seed: number,
  choices = 4,
): ExerciseItem {
  const r = rng(seed);
  const key = refKey(ref);

  switch (ref.type) {
    case 'teach':
      return buildTeach(ref.target, key);
    case 'pickImage':
    case 'listenPick':
      return buildIntroChoice(ref, key, choices, r);
    case 'tone':
      return {
        kind: 'tone',
        key,
        prompt: `Đọc to “${ref.word}” (${toneName(ref.tone)})`,
        tone: ref.tone,
        word: ref.word,
      };
    case 'meaning': {
      const w = findWord(ref.word);
      if (!w) throw new Error(`Không có từ ${ref.word}`);
      const near = nearWords(w.id);
      const explanation = `“${w.vi}” = ${w.en}.${w.note ? ` ${w.note}` : ''}`;
      if (ref.dir === 'vi-en') {
        return {
          kind: 'choice',
          key,
          variant: 'meaning',
          prompt: `“${w.vi}” nghĩa là gì?`,
          speak: w.vi,
          options: options(w.en, near.map(x => x.en), choices, r),
          answer: w.en,
          explanation,
        };
      }
      return {
        kind: 'choice',
        key,
        variant: 'meaning',
        prompt: `Chọn từ tiếng Việt nghĩa là “${w.en}”`,
        options: options(w.vi, near.map(x => x.vi), choices, r),
        answer: w.vi,
        explanation,
      };
    }
    case 'listen': {
      const w = findWord(ref.word);
      if (!w) throw new Error(`Không có từ ${ref.word}`);
      const near = nearWords(w.id);
      return {
        kind: 'choice',
        key,
        variant: 'listen',
        prompt: 'Nghe và chọn từ bạn nghe được',
        speak: w.vi,
        options: options(w.vi, near.map(x => x.vi), choices, r),
        answer: w.vi,
        explanation: `“${w.vi}” = ${w.en}.`,
      };
    }
    case 'fill': {
      const s = findSentence(ref.sentence);
      const tok = s?.tokens[ref.blank];
      if (!s || !tok) throw new Error(`Không có câu ${ref.sentence}#${ref.blank}`);
      const order = s.accepted[0];
      const full = order.map(i => s.tokens[i].text).join(' ');
      const shown = order
        .map(i => (i === ref.blank ? '____' : s.tokens[i].text))
        .join(' ');
      const pool = SENTENCES.flatMap(x =>
        x.tokens.filter(k => k.tag === tok.tag).map(k => k.text),
      );
      return {
        kind: 'choice',
        key,
        variant: 'fill',
        prompt: 'Điền vào chỗ trống',
        display: shown,
        hint: s.translation,
        options: options(tok.text, pool, choices, r),
        answer: tok.text,
        explanation: `Câu đầy đủ: “${full}” — ${s.translation}`,
      };
    }
    case 'pronoun': {
      const p = HONORIFIC_PAIRS.find(x => x.id === ref.pair);
      if (!p) throw new Error(`Không có cặp ${ref.pair}`);
      return {
        kind: 'choice',
        key,
        variant: 'pronoun',
        prompt: `${p.relationName}: bạn gọi người nghe là “${p.listener}”. Bạn tự xưng là gì?`,
        options: options(
          p.speaker,
          pronounDistractors(p.speaker, p.listener),
          choices,
          r,
        ),
        answer: p.speaker,
        explanation: `${p.example} — ${p.explanation}`,
      };
    }
    case 'dialect': {
      const e = DIALECT_ENTRIES.find(x => x.id === ref.entry);
      if (!e || e[ref.region] === e.north) {
        throw new Error(`Không có mục ${ref.entry}/${ref.region}`);
      }
      const answer = e[ref.region];
      const banned = new Set([e.north, e.central, e.south].map(norm));
      const pool = DIALECT_ENTRIES.filter(x => x.id !== e.id)
        .flatMap(x => [x[ref.region], x.north])
        .filter(p => !banned.has(norm(p)));
      return {
        kind: 'choice',
        key,
        variant: 'dialect',
        prompt: `Người miền ${REGION_VI[ref.region]} gọi “${e.north}” là gì?`,
        options: options(answer, pool, choices, r),
        answer,
        explanation: `${e.meaning}: Bắc “${e.north}”, Trung “${e.central}”, Nam “${e.south}”.`,
      };
    }
    case 'situation': {
      const s = findSituation(ref.situation);
      if (!s) throw new Error(`Không có tình huống ${ref.situation}`);
      const answer = pairLabel(s.a6.speaker, s.a6.listener);
      return {
        kind: 'choice',
        key,
        variant: 'situation',
        prompt: 'Bạn xưng là gì và gọi người kia là gì? (xưng – gọi)',
        display: s.scene,
        options: options(
          answer,
          situationDistractors(s.a6.speaker, s.a6.listener),
          choices,
          r,
        ),
        answer,
        explanation: s.a6.explanation,
      };
    }
    case 'build': {
      const s = findSentence(ref.sentence);
      if (!s) throw new Error(`Không có câu ${ref.sentence}`);
      return {
        kind: 'build',
        key,
        prompt: `Xếp thành câu: “${s.translation}”`,
        sentence: s,
      };
    }
    case 'assemble': {
      const syl = findSyllable(ref.syllable);
      if (!syl) throw new Error(`Không có tiếng ${ref.syllable}`);
      const onsetPool = ['', ...LETTERS.filter(l => l.kind !== 'vowel').map(l => l.id)];
      const rimePool = [
        ...LETTERS.filter(l => l.kind === 'vowel').map(l => l.id),
        ...Array.from(new Set(SYLLABLES.map(x => x.rime))),
      ];
      const tonePool: ToneId[] = ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'];
      const pick3 = <T,>(ans: T, pool: readonly T[]): T[] => {
        const uniq = pool.filter(x => x !== ans);
        return shuffle([ans, ...shuffle(uniq, r).slice(0, 2)], r);
      };
      return {
        kind: 'assemble',
        key,
        prompt: 'Ghép thành tiếng',
        text: syl.text,
        onset: syl.onset,
        rime: syl.rime,
        tone: syl.tone,
        onsets: pick3(syl.onset ?? '', onsetPool),
        rimes: pick3(syl.rime, rimePool),
        tones: pick3(syl.tone, tonePool),
      };
    }
    case 'speak': {
      const s = findSentence(ref.sentence);
      return {
        kind: 'unsupported',
        key,
        originalType: 'speak',
        prompt: 'Nghe rồi đọc to cả câu',
        text: s ? sentenceText(s) : ref.sentence,
        hint: s?.translation,
      };
    }
    case 'story':
      return {
        kind: 'unsupported',
        key,
        originalType: 'story',
        prompt: 'Nghe truyện rồi trả lời câu hỏi',
        text: ref.story,
      };
  }
}

export function displayPiece(kind: 'onset' | 'rime', id: string): string {
  if (kind === 'onset') {
    if (!id) return '∅';
    return findLetter(id)?.glyph ?? id;
  }
  return rimeText(id) ?? findRime(id)?.text ?? id;
}

export function parseRefKey(key: string): ExerciseRef | null {
  const [type, a, b, extra] = key.split(':');
  if (!a) return null;
  switch (type) {
    case 'meaning':
      return b === 'vi-en' || b === 'en-vi'
        ? { type, word: a, dir: b }
        : null;
    case 'listen':
      return { type, word: a };
    case 'fill':
      return b !== undefined && /^\d+$/.test(b)
        ? { type, sentence: a, blank: Number(b) }
        : null;
    case 'build':
    case 'speak':
      return { type, sentence: a };
    case 'tone':
      return b ? { type, tone: a as ToneId, word: b } : null;
    case 'pronoun':
      return { type, pair: a };
    case 'dialect':
      return b === 'central' || b === 'south'
        ? { type, entry: a, region: b }
        : null;
    case 'situation':
      return { type, situation: a };
    case 'story':
      return { type, story: a };
    case 'teach':
      return extra === undefined &&
        b &&
        (a === 'word' || a === 'syllable' || a === 'letter' || a === 'rime')
        ? { type, target: { kind: a, id: b } }
        : null;
    case 'pickImage':
      return extra === undefined && b && (a === 'word' || a === 'syllable')
        ? { type, target: { kind: a, id: b } }
        : null;
    case 'listenPick':
      return extra === undefined &&
        b &&
        (a === 'syllable' || a === 'letter' || a === 'rime')
        ? { type, target: { kind: a, id: b } }
        : null;
    case 'assemble':
      return b === undefined ? { type, syllable: a } : null;
    default:
      return null;
  }
}

export function isResolvable(ref: ExerciseRef): boolean {
  try {
    buildItem(ref, 1);
    return true;
  } catch {
    return false;
  }
}

export function mistakeRefs(
  mistakes: readonly { key: string; at: string }[],
  limit = 8,
): ExerciseRef[] {
  const seen = new Set<string>();
  const out: ExerciseRef[] = [];
  for (const m of [...mistakes].reverse()) {
    if (out.length >= limit || seen.has(m.key)) continue;
    seen.add(m.key);
    const ref = parseRefKey(m.key);
    if (ref && isResolvable(ref)) out.push(ref);
  }
  return out;
}

const TONE_WORDS: Record<ToneId, [string, string]> = {
  ngang: ['tên', 'không'],
  huyen: ['chào', 'đường'],
  sac: ['bốn', 'trái'],
  hoi: ['khỏe', 'phở'],
  nga: ['mã', 'ngã'],
  nang: ['chợ', 'chị'],
};

export function toneDrill(tone: ToneId): ExerciseRef[] {
  const ref = getTone(tone);
  const words = [ref?.syllable ?? 'ma', ...TONE_WORDS[tone]];
  return words.map(word => ({ type: 'tone', tone, word }));
}

function wordAsked(ref: ExerciseRef): string | undefined {
  if (ref.type === 'meaning' || ref.type === 'listen') return ref.word;
  if (ref.type === 'pickImage' && ref.target.kind === 'word') return ref.target.id;
  return undefined;
}

export function withTeachCards(lesson: Lesson): ExerciseRef[] {
  const first = new Map<string, { lessonId: string; index: number }>();
  const introLessons = new Set<string>();
  for (const unit of COURSE.units) {
    for (const l of unit.lessons) {
      if (isIntroUnit(unit)) introLessons.add(l.id);
      l.exercises.forEach((ref, index) => {
        const w = wordAsked(ref);
        if (w && !first.has(w)) first.set(w, { lessonId: l.id, index });
      });
    }
  }
  if (introLessons.has(lesson.id)) return lesson.exercises;

  const taught = new Set(
    lesson.exercises.flatMap(ref =>
      ref.type === 'teach' && ref.target.kind === 'word' ? [ref.target.id] : [],
    ),
  );
  return lesson.exercises.flatMap<ExerciseRef>((ref, index) => {
    const w = wordAsked(ref);
    if (!w || taught.has(w)) return [ref];
    const pos = first.get(w);
    if (pos?.lessonId !== lesson.id || pos.index !== index) return [ref];
    return [{ type: 'teach', target: { kind: 'word', id: w } }, ref];
  });
}

export function nextLessonAfter(
  lessonsDoneMap: Record<string, unknown>,
): Lesson | undefined {
  for (const unit of COURSE.units) {
    for (const lesson of unit.lessons) {
      if (!lesson.roleplay && !lessonsDoneMap[lesson.id]) return lesson;
    }
  }
  return undefined;
}
