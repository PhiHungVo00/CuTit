import { lessonDialectEntry, localizeText, type Dialect } from '../../../../packages/content/src/dialects/dialectMap';
import { lessonHonorificPair } from '../../../../packages/content/src/honorifics/HonorificInterpreter';
/**
 * Dựng bài tập cụ thể từ `ExerciseRef` (port từ `packages/exercises/src/build.ts`
 * và `apps/mfe-path/src/review/reviewModel.ts` + `teachCards.ts`).
 * Xác định theo seed để cùng bài + cùng seed => cùng đề & thứ tự đáp án.
 */
import {
  dialogueForLesson,
  getCourse,
  getDialectEntries,
  getHonorificPairs,
  getLetters,
  getSyllables,
  getCourseWords,
  getAllSentences,
  findLetter,
  findMedia,
  findStory,
  findRime,
  findSentence,
  findSituation,
  findSyllable,
  findTeachContent,
  findWord,
  getTone,
  introChoicePools,
  introPieceIds,
  introSpellingTwins,
  introToneSiblings,
  isIntroUnit,
  lessonSupported,
  rimeText,
  sentenceText,
  type ExerciseRef,
  type Lesson,
  type SentenceBank,
  type Syllable,
  type TeachTarget,
  type ToneId,
  type TraceGlyph,
} from './contentData';
import { exerciseMessages } from '../i18n/lesson';
import { getUiLanguage, type UiLanguage } from '../i18n';
import { refKey } from './lessonSession';

export interface ExerciseResult {
  key: string;
  correct: boolean;
  skipped: boolean;
  quality: number;
  answer: string;
  /** Đáp án lần đầu: chữ của lựa chọn, hoặc thứ tự mảnh từ của câu xếp. */
  selected?: string | number[];
  selectedStory?: string[];
  storyScore?: { correct: number; total: number; passed: boolean };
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
      /** Tiếng, chữ, vần Nhập môn: đề tranh có thêm nút nghe thay cho nhìn. */
      hearPicture?: boolean;
      image?: string;
      options: string[];
      answer: string;
      explanation: string;
      /** Nghĩa của phương án nhiễu đã chọn nhầm, chỉ khi không mơ hồ. */
      glosses?: Record<string, string>;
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
      image?: string;
      onset: string | null;
      rime: string;
      tone: ToneId;
      onsets: string[];
      rimes: string[];
      tones: ToneId[];
    }
  | {
      kind: 'speak';
      key: string;
      prompt: string;
      text: string;
      translation: string;
    }
  | {
      kind: 'story';
      key: string;
      prompt: string;
      title: string;
      titleEn: string;
      lines: { speaker: string; text: string; en: string }[];
      questions: {
        question: string;
        questionEn: string;
        options: string[];
        answer: string;
      }[];
    }
  | {
      kind: 'trace';
      key: string;
      prompt: string;
      glyph: TraceGlyph;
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
  trace: 'Tô chữ',
  traceLetter: 'Tô chữ',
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

const soundOf = (glyph: string, dialect: Dialect) =>
  dialect !== 'north' && glyph === 'v'
    ? 'd'
    : SOUND_GROUPS.find(group => group.includes(glyph))?.[0] ?? glyph;

const COMMON_RIMES: Record<string, string> = { yêu: 'iêu', yên: 'iên' };
const NORTH_RIMES: Record<string, string> = { ưu: 'iu', ươu: 'iêu' };
const CENTRAL_SOUTH_RIMES: Record<string, string> = {
  inh: 'in',
  ênh: 'ên',
  ich: 'it',
  êch: 'êt',
  iêm: 'im',
  iêp: 'ip',
  iêu: 'iu',
  uôi: 'ui',
  ươi: 'ưi',
  uôm: 'um',
  ươm: 'ưm',
};

const rimeSound = (rime: string, dialect: Dialect) => {
  const normalized = norm(rime);
  const common = COMMON_RIMES[normalized] ?? normalized;
  if (dialect === 'north') return soundOf(NORTH_RIMES[common] ?? common, dialect);
  const adjusted = common.replace(/ng$/, 'n').replace(/c$/, 't');
  return soundOf(CENTRAL_SOUTH_RIMES[adjusted] ?? adjusted, dialect);
};

function introSoundKey(kind: TeachTarget['kind'], dialect: Dialect): (text: string) => string {
  if (kind === 'letter') return text => soundOf(norm(text), dialect);
  if (kind === 'rime') return text => rimeSound(text, dialect);
  if (kind !== 'syllable') return norm;
  const byText = new Map(getSyllables().map(s => [norm(s.text), s]));
  return text => {
    const n = norm(text);
    const syl = byText.get(n);
    if (!syl) return n;
    return [
      syl.onset ? soundOf(findLetter(syl.onset)?.glyph ?? syl.onset, dialect) : '',
      rimeSound(rimeText(syl.rime) ?? syl.rime, dialect),
      dialect !== 'north' && syl.tone === 'nga' ? 'hoi' : syl.tone,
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
  return getCourseWords().filter(w => w.id !== id)
    .sort((a, b) => Math.abs(numericId(a.id) - n) - Math.abs(numericId(b.id) - n))
    .slice(0, count);
}

/** Chỉ đối chiếu khi đáp án chọn nhầm có đúng một nghĩa trong nhóm từ đã dùng. */
function glossesOf(near: ReturnType<typeof nearWords>, english: boolean, loc: (text: string) => string): Record<string, string> {
  const words = near.map(({ vi, en }) => ({ vi: loc(vi), en }));
  const key = english ? 'en' : 'vi';
  return Object.fromEntries(words
    .filter(w => words.filter(other => other[key] === w[key]).length === 1)
    .map(w => [w[key], `“${w.vi}” = ${w.en}.`]));
}

/** Phần nghĩa tiếng Anh trong ngoặc của mục phương ngữ, vd. "Bắp ngô (Corn)" => "Corn" */
function meaningFor(meaning: string, lang: UiLanguage): string {
  if (lang === 'vi') return meaning;
  return /\(([^()]+)\)\s*$/.exec(meaning)?.[1] ?? meaning;
}

function* introFallback(kind: TeachTarget['kind'], dialect: Dialect): Iterable<string> {
  for (const unit of getCourse().units) {
    if (!isIntroUnit(unit)) continue;
    for (const lesson of unit.lessons) {
      for (const ref of lesson.exercises) {
        if (!('target' in ref) || ref.target.kind !== kind) continue;
        const content = findTeachContent(ref.target);
        if (content) yield kind === 'word' ? localizeText(content.text, dialect) : content.text;
      }
    }
  }
}

export function toneName(id: ToneId, lang: 'vi' | 'en' = 'vi'): string {
  const tone = getTone(id);
  return ((lang === 'en' ? tone?.nameEn : tone?.name) ?? id).toLowerCase();
}

function buildTeach(
  target: TeachTarget,
  key: string,
  dialect: Dialect = 'north',
  lang: UiLanguage = 'vi',
): Extract<ExerciseItem, { kind: 'teach' }> {
  const content = findTeachContent(target);
  if (!content) {
    throw new Error(`Không có mục ${target.id}`);
  }
  const text = target.kind === 'word' ? localizeText(content.text, dialect) : content.text;
  let syllableInfo: string | undefined;
  if (target.kind === 'syllable') {
    const syl = findSyllable(target.id);
    if (syl) {
      const onset = syl.onset ? findLetter(syl.onset)?.glyph : undefined;
      const rime = rimeText(syl.rime);
      if (rime) {
        const tone = toneName(syl.tone, lang).replace(/^thanh /, '');
        syllableInfo = `${onset ? `${onset} + ${rime}` : rime} + ${tone}`;
      }
    }
  }
  return {
    kind: 'teach',
    key,
    text,
    sound: content.sound ?? text,
    meaning: content.meaning,
    note: lang === 'en' ? content.noteEn : content.note,
    image: content.image,
    syllableInfo,
  };
}

function buildIntroChoice(
  ref: Extract<ExerciseRef, { type: 'pickImage' | 'listenPick' }>,
  key: string,
  choices: number,
  r: () => number,
  dialect: Dialect,
  lang: UiLanguage,
): ExerciseItem {
  const { kind, id } = ref.target;
  const loc = (text: string) => localizeText(text, dialect);
  const card = buildTeach(ref.target, key, dialect, lang);
  const asset = ref.type === 'pickImage' && card.image ? findMedia(card.image) : undefined;
  const image = asset?.id;
  const pools =
    kind === 'word'
      ? [nearWords(id).map(w => loc(w.vi))]
      : introChoicePools({ kind, id });
  if (ref.type === 'listenPick' && kind === 'syllable') {
    pools.unshift(introToneSiblings(id));
  }
  const soundKey = introSoundKey(kind, dialect);
  const answerSound = soundKey(card.text);
  const eligiblePools =
    image && kind === 'syllable'
      ? pools.map(g => g.filter(text => soundKey(text) !== answerSound))
      : pools;
  const pool = eligiblePools.pop() ?? [];
  const optionKey = asset?.file ? norm : soundKey;
  let selected = options(card.text, pool, choices, r, eligiblePools, optionKey);
  const minimum = Math.min(3, choices);
  if (selected.length < minimum) {
    const seen = new Set(selected.map(optionKey));
    for (const text of introFallback(kind, dialect)) {
      const cand = optionKey(text);
      if (seen.has(cand) || soundKey(text) === answerSound) continue;
      seen.add(cand);
      selected.push(text);
      if (selected.length === minimum) break;
    }
    selected = shuffle(selected, r);
  }
  return {
    kind: 'choice',
    key,
    variant: image ? 'pickImage' : 'listenPick',
    prompt: exerciseMessages.in(lang, image ? 'pickImagePrompt' : 'listenPickPrompt'),
    image,
    hearPicture: kind !== 'word',
    speak: card.sound,
    options: selected,
    answer: card.text,
    explanation: card.meaning ?? card.note ?? '',
  };
}

function assemblePieces(syl: Syllable, r: () => number, dialect: Dialect, lessonId?: string) {
  const choose = <T,>(ans: T, pool: readonly T[], preferred: readonly T[] = []): T[] => {
    const distractors = shuffle(pool.filter(piece => piece !== ans), r);
    const first = distractors.findIndex(piece => preferred.includes(piece));
    if (first >= 2) distractors.unshift(...distractors.splice(first, 1));
    return shuffle([ans, ...distractors.slice(0, 2)], r);
  };
  const { onsets, rimes } = introPieceIds(syl, lessonId);
  const onset = syl.onset ?? '';
  const tonePool: ToneId[] = ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'];
  // Người học chỉ nghe: bỏ mảnh mà giọng miền này đọc giống đáp án. c/k/q, g/gh, ng/ngh giữ lại vì vần quyết định cách viết.
  const twins = introSpellingTwins(onset);
  const onsetSound = (id: string) => soundOf(findLetter(id)?.glyph ?? id, dialect);
  const rimeSoundOf = (id: string) => rimeSound(rimeText(id) ?? id, dialect);
  const toneSound = (id: string) => (dialect !== 'north' && id === 'nga' ? 'hoi' : id);
  return {
    onsets: choose(
      onset,
      onsets.filter(id => twins.includes(id) || onsetSound(id) !== onsetSound(onset)),
      twins,
    ),
    rimes: choose(
      syl.rime,
      rimes.filter(id => rimeSoundOf(id) !== rimeSoundOf(syl.rime)),
    ),
    tones: choose(
      syl.tone,
      tonePool.filter(id => toneSound(id) !== toneSound(syl.tone)),
    ),
  };
}

const firstTerm = (s: string) => s.split('/')[0].trim();
const pairLabel = (speaker: string, listener: string) =>
  `${firstTerm(speaker)} – ${firstTerm(listener)}`;

function pronounDistractors(answer: string, listener: string): string[] {
  const listeners = new Set(listener.split('/').map(norm));
  const sameListener = getHonorificPairs().filter(x =>
    x.listener.split('/').some(l => listeners.has(norm(l))),
  ).map(x => norm(x.speaker));
  const kin = ['cháu', 'con'].includes(norm(answer)) ? ['cháu', 'con'] : [];
  const banned = new Set([...sameListener, ...kin, 'tôi']);
  return getHonorificPairs().map(x => x.speaker).filter(sp => !banned.has(norm(sp)));
}

function situationDistractors(speaker: string, listener: string): string[] {
  const peers = new Set(['mình – bạn', 'tớ – cậu']);
  const answer = pairLabel(speaker, listener);
  const out = new Set<string>();
  for (const p of getHonorificPairs()) {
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
  dialect: Dialect = 'north',
  lang: UiLanguage = getUiLanguage(),
  lessonId?: string,
): ExerciseItem {
  const r = rng(seed);
  const en = lang === 'en';
  const t = (...args: Parameters<typeof exerciseMessages.t>) => exerciseMessages.in(lang, ...args);
  const loc = (text: string) => localizeText(text, dialect);
  const key = refKey(ref);

  switch (ref.type) {
    case 'teach':
      return buildTeach(ref.target, key, dialect, lang);
    case 'trace':
      return { kind: 'trace', key, prompt: t('tracePrompt'), glyph: ref.glyph };
    case 'traceLetter':
      return { kind: 'trace', key, prompt: t('tracePrompt'), glyph: ref.letter };
    case 'pickImage':
    case 'listenPick':
      return buildIntroChoice(ref, key, choices, r, dialect, lang);
    case 'tone':
      if (!getTone(ref.tone)) throw new Error(`Không có thanh ${ref.tone}`);
      return {
        kind: 'tone',
        key,
        prompt: t('qTone', { word: ref.word, tone: toneName(ref.tone, lang) }),
        tone: ref.tone,
        word: ref.word,
      };
    case 'meaning': {
      const w = findWord(ref.word);
      if (!w) throw new Error(`Không có từ ${ref.word}`);
      const near = nearWords(w.id);
      const word = loc(w.vi);
      const note = en ? w.noteEn : w.note;
      const explanation = `“${word}” = ${w.en}.${note ? ` ${note}` : ''}`;
      if (ref.dir === 'vi-en') {
        return {
          kind: 'choice',
          key,
          variant: 'meaning',
          prompt: t('qMeaningViEn', { word }),
          speak: word,
          options: options(w.en, near.map(x => x.en), choices, r),
          answer: w.en,
          explanation,
          glosses: glossesOf(near, true, loc),
        };
      }
      return {
        kind: 'choice',
        key,
        variant: 'meaning',
        prompt: t('qMeaningEnVi', { meaning: w.en }),
        options: options(word, near.map(x => loc(x.vi)), choices, r),
        answer: word,
        explanation,
        glosses: glossesOf(near, false, loc),
      };
    }
    case 'listen': {
      const w = findWord(ref.word);
      if (!w) throw new Error(`Không có từ ${ref.word}`);
      const near = nearWords(w.id);
      const word = loc(w.vi);
      return {
        kind: 'choice',
        key,
        variant: 'listen',
        prompt: t('qListen'),
        glosses: glossesOf(near, false, loc),
        speak: word,
        options: options(word, near.map(x => loc(x.vi)), choices, r),
        answer: word,
        explanation: `“${word}” = ${w.en}.`,
      };
    }
    case 'fill': {
      const s = findSentence(ref.sentence);
      const tok = s?.tokens[ref.blank];
      if (!s || !tok) throw new Error(`Không có câu ${ref.sentence}#${ref.blank}`);
      const order = s.accepted[0];
      const full = loc(order.map(i => s.tokens[i].text).join(' '));
      const shown = order
        .map(i => (i === ref.blank ? '____' : loc(s.tokens[i].text)))
        .join(' ');
      const pool = getAllSentences().flatMap(x =>
        x.tokens.filter(k => k.tag === tok.tag).map(k => k.text),
      );
      return {
        kind: 'choice',
        key,
        variant: 'fill',
        prompt: t('qFill'),
        display: shown,
        hint: s.translation,
        options: options(loc(tok.text), pool.map(loc), choices, r),
        answer: loc(tok.text),
        explanation: t('exFill', { sentence: full, translation: s.translation }),
      };
    }
    case 'pronoun': {
      const p = lessonHonorificPair(getHonorificPairs(), ref.pair);
      if (!p) throw new Error(`Không có cặp ${ref.pair}`);
      return {
        kind: 'choice',
        key,
        variant: 'pronoun',
        prompt: t('qPronoun', { relation: en && p.relationNameEn ? p.relationNameEn : p.relationName, listener: p.listener }),
        options: options(
          p.speaker,
          pronounDistractors(p.speaker, p.listener),
          choices,
          r,
        ),
        answer: p.speaker,
        explanation: `${p.example} — ${en && p.explanationEn ? p.explanationEn : p.explanation}`,
      };
    }
    case 'dialect': {
      const e = lessonDialectEntry(getDialectEntries(), ref.entry, ref.region);
      if (!e || e[ref.region] === e.north) {
        throw new Error(`Không có mục ${ref.entry}/${ref.region}`);
      }
      const answer = e[ref.region];
      const banned = new Set([e.north, e.central, e.south].map(norm));
      const pool = getDialectEntries().filter(x => x.id !== e.id)
        .flatMap(x => [x[ref.region], x.north])
        .filter(p => !banned.has(norm(p)));
      return {
        kind: 'choice',
        key,
        variant: 'dialect',
        prompt: t('qDialect', { region: t(`region.${ref.region}`), word: e.north }),
        options: options(answer, pool, choices, r),
        answer,
        explanation: t('exDialect', { meaning: meaningFor(e.meaning, lang), north: e.north, central: e.central, south: e.south }),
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
        prompt: t('qSituation'),
        display: s.scene,
        hint: en ? s.sceneEn : undefined,
        options: options(
          answer,
          situationDistractors(s.a6.speaker, s.a6.listener),
          choices,
          r,
        ),
        answer,
        explanation: en ? s.a6.explanationEn : s.a6.explanation,
      };
    }
    case 'build': {
      const s = findSentence(ref.sentence);
      if (!s) throw new Error(`Không có câu ${ref.sentence}`);
      return {
        kind: 'build',
        key,
        prompt: t('qBuild', { translation: s.translation }),
        sentence: { ...s, tokens: s.tokens.map(token => ({ ...token, text: loc(token.text) })) },
      };
    }
    case 'assemble': {
      const syl = findSyllable(ref.syllable);
      if (!syl) throw new Error(`Không có tiếng ${ref.syllable}`);
      const pieces = assemblePieces(syl, r, dialect, lessonId);
      return {
        kind: 'assemble',
        key,
        prompt: t('assemblePrompt'),
        text: syl.text,
        image: syl.image,
        onset: syl.onset,
        rime: syl.rime,
        tone: syl.tone,
        ...pieces,
      };
    }
    case 'speak': {
      const s = findSentence(ref.sentence);
      if (!s) throw new Error(`Không có câu ${ref.sentence}`);
      return {
        kind: 'speak',
        key,
        prompt: t('qSpeak'),
        text: loc(sentenceText(s)),
        translation: s.translation,
      };
    }
    case 'story': {
      const story = findStory(ref.story);
      if (!story) throw new Error(`Không có truyện ${ref.story}`);
      return {
        kind: 'story',
        key,
        prompt: t('qStory'),
        title: loc(story.title),
        titleEn: story.titleEn,
        lines: story.lines.map(line => ({ ...line, text: loc(line.text) })),
        questions: story.questions.map(q => ({
          question: loc(q.q),
          questionEn: q.qEn,
          answer: loc(q.answer),
          options: options(loc(q.answer), q.distractors.map(loc), q.distractors.length + 1, r),
        })),
      };
    }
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
    case 'trace':
      return b === undefined ? { type, glyph: a as Extract<ExerciseRef, { type: 'trace' }>['glyph'] } : null;
    case 'traceLetter':
      return b === undefined && /^l\d+$/.test(a) ? { type, letter: a as `l${number}` } : null;
    default:
      return null;
  }
}

export function isResolvable(ref: ExerciseRef): boolean {
  if (ref.type === 'pickImage') return Boolean(findTeachContent(ref.target)?.image);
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
  for (const unit of getCourse().units) {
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
  testedOut: Readonly<Record<string, string>> = {},
  skipIntro = false,
): Lesson | undefined {
  const units = getCourse().units
    .filter(unit => !('inactive' in unit && unit.inactive) && (!isIntroUnit(unit) || unit.reviewed || __DEV__))
    .map(unit => ({ unit, active: unit.lessons.filter(lesson => !lesson.inactive) }))
    .filter(({ active }) => active.some(lesson => lessonSupported(lesson.id)));
  const introSkipped = skipIntro || units.some(({ unit, active }) => !isIntroUnit(unit) &&
    (Boolean(testedOut[unit.id]) || active.some(lesson => Boolean(lessonsDoneMap[lesson.id]))));

  for (const { unit, active } of units) {
    if (testedOut[unit.id] || (introSkipped && isIntroUnit(unit))) continue;
    const next = active.find(lesson => !lessonsDoneMap[lesson.id] && lessonSupported(lesson.id) &&
      (!lesson.roleplay || dialogueForLesson(unit.id, lesson, { includeUnreviewed: __DEV__ })));
    if (next) return next;
  }
  return undefined;
}
