/**
 * Dựng bài tập cụ thể từ tham chiếu của khóa học (ExerciseRef). Xác định theo seed: cùng ref + seed => cùng
 * lựa chọn, để phiên học dựng lại được và test e2e tính trước được. Không có thuật toán học mới ở đây
 * (chỉ chọn nhiễu ngẫu nhiên có seed); chấm ghép câu dùng A8, luyện thanh dùng A1/A2.
 */
import {
  getAllSentences,
  getCourseWords,
  getDialectEntries,
  getHonorificPairs,
  lessonDialectEntry,
  lessonHonorificPair,
  PitchReferenceFlyweight,
  findLetter,
  findMedia,
  findSentence,
  findSituation,
  findStory,
  findSyllable,
  findTeachContent,
  getCourse,
  getSyllables,
  introChoicePools,
  introPieceIds,
  introSpellingTwins,
  introToneSiblings,
  isIntroUnit,
  rimeText,
  situationAnswer,
  findWord,
  localizeText,
  sentenceText,
  type ExerciseRef,
  type Syllable,
  type TraceGlyph,
  type TeachTarget,
  type ToneId,
} from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { meaningFor, t } from './i18n';
import type { ExerciseItem, ExerciseResult } from './types';

const lang = () => learnerStore.getState().preferences.uiLanguage;
/** Chế độ miền (GĐ2): đổi từ vựng hiển thị/đọc theo miền đã chọn (A7). refKey KHÔNG đổi (thẻ ôn, lỗi gần đây dùng chung) */
const loc = (text: string) => localizeText(text, learnerStore.getState().preferences.dialect);
const learnerDialect = () => learnerStore.getState().preferences.dialect;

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

/** Đáp án + (n-1) nhiễu khác đáp án, không trùng nhau (so khớp NFC, không phân biệt hoa thường) */
function options(answer: string, pool: readonly string[], n: number, r: () => number, prioritizedPools: readonly string[][] = [], optionKey = norm): string[] {
  const seen = new Set([optionKey(answer)]);
  const distractors: string[] = [];
  for (const p of [...prioritizedPools.flatMap((group) => shuffle(group, r)), ...shuffle(pool, r)]) {
    if (distractors.length >= n - 1) break;
    const key = optionKey(p);
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(p);
  }
  return shuffle([answer, ...distractors], r);
}

type Dialect = ReturnType<typeof learnerDialect>;

// Tránh phương án đồng âm theo giọng của miền người học.
const soundGroups = [
  ['i', 'y'], ['c', 'k', 'q'], ['g', 'gh'], ['ng', 'ngh'],
  ['d', 'gi', 'r'], ['s', 'x'], ['ch', 'tr'],
];
const soundOf = (glyph: string, dialect: Dialect) =>
  dialect !== 'north' && glyph === 'v' ? 'd' : soundGroups.find((group) => group.includes(glyph))?.[0] ?? glyph;

const commonRimes: Record<string, string> = { yêu: 'iêu', yên: 'iên' };
const northRimes: Record<string, string> = { ưu: 'iu', ươu: 'iêu' };
const centralSouthRimes: Record<string, string> = {
  inh: 'in', ênh: 'ên', ich: 'it', êch: 'êt',
  iêm: 'im', iêp: 'ip', iêu: 'iu', uôi: 'ui', ươi: 'ưi', uôm: 'um', ươm: 'ưm',
};
const rimeSound = (rime: string, dialect: Dialect) => {
  const normalized = norm(rime);
  const common = commonRimes[normalized] ?? normalized;
  if (dialect === 'north') return soundOf(northRimes[common] ?? common, dialect);
  const adjusted = common.replace(/ng$/, 'n').replace(/c$/, 't');
  return soundOf(centralSouthRimes[adjusted] ?? adjusted, dialect);
};

const syllablesByText = new WeakMap<readonly Syllable[], Map<string, Syllable>>();

function introSoundKey(kind: TeachTarget['kind'], dialect: Dialect = learnerDialect()): (text: string) => string {
  if (kind === 'letter') return (text) => soundOf(norm(text), dialect);
  if (kind === 'rime') return (text) => rimeSound(text, dialect);
  if (kind !== 'syllable') return norm;
  const source = getSyllables();
  let syllables = syllablesByText.get(source);
  if (!syllables) {
    syllables = new Map(source.map((entry) => [norm(entry.text), entry]));
    syllablesByText.set(source, syllables);
  }
  return (text) => {
    const normalized = norm(text);
    const syllable = syllables.get(normalized);
    if (!syllable) return normalized;
    const { onset, rime, tone } = syllable;
    return [
      onset && soundOf(findLetter(onset)?.glyph ?? onset, dialect),
      rimeSound(rimeText(rime) ?? rime, dialect),
      dialect !== 'north' && tone === 'nga' ? 'hoi' : tone,
    ].join(':');
  };
}

const numericId = (id: string) => Number(id.slice(1));
/** Nhiễu ưu tiên từ gần về id (cùng unit, cùng chủ đề) */
function nearWords(id: string, count = 8) {
  const n = numericId(id);
  return getCourseWords().filter((w) => w.id !== id)
    .sort((a, b) => Math.abs(numericId(a.id) - n) - Math.abs(numericId(b.id) - n))
    .slice(0, count);
}

/** Chỉ đối chiếu khi đáp án chọn nhầm có đúng một nghĩa trong nhóm từ đã dùng. */
function glosses(near: ReturnType<typeof nearWords>, english: boolean): Record<string, string> {
  const words = near.map(({ vi, en }) => ({ vi: loc(vi), en }));
  const key = english ? 'en' : 'vi';
  return Object.fromEntries(words
    .filter((w) => words.filter((other) => other[key] === w[key]).length === 1)
    .map((w) => [w[key], `“${w.vi}” = ${w.en}.`]));
}

export const toneName = (id: ToneId, language = lang()) => {
  const tone = PitchReferenceFlyweight.get(id);
  return (language === 'en' ? tone.nameEn : tone.name).toLowerCase();
};

function requireEntry<T>(entry: T | undefined, id: string): T {
  if (!entry) throw new Error(`Không có mục ${id}`);
  return entry;
}

function teachItem(target: TeachTarget, key: string): Extract<ExerciseItem, { kind: 'teach' }> {
  const content = requireEntry(findTeachContent(target), target.id);
  const word = target.kind === 'word';
  const text = word ? loc(content.text) : content.text;
  return {
    kind: 'teach',
    key,
    text,
    sound: content.sound ?? text,
    meaning: content.meaning,
    note: lang() === 'en' ? content.noteEn : content.note,
    image: content.image,
    ...(word ? {} : { voice: learnerDialect() }),
  };
}

function* introFallback(kind: TeachTarget['kind']): Iterable<string> {
  // Thứ tự bài học giữ mục đã học trước mục học sau gần nhất.
  for (const unit of getCourse().units) {
    if (!isIntroUnit(unit)) continue;
    for (const lesson of unit.lessons) {
      for (const ref of lesson.exercises) {
        if (!('target' in ref) || ref.target.kind !== kind) continue;
        const content = findTeachContent(ref.target);
        if (content) yield kind === 'word' ? loc(content.text) : content.text;
      }
    }
  }
}

function introChoice(ref: Extract<ExerciseRef, { type: 'pickImage' | 'listenPick' }>, key: string, choices: number, r: () => number): ExerciseItem {
  const { kind, id } = ref.target;
  const card = teachItem(ref.target, key);
  const asset = ref.type === 'pickImage' && card.image ? findMedia(card.image) : undefined;
  const image = asset?.id;
  const pools = kind === 'word' ? [nearWords(id).map((word) => loc(word.vi))] : introChoicePools({ kind, id });
  if (ref.type === 'listenPick' && kind === 'syllable') pools.unshift(introToneSiblings(id));
  const soundKey = introSoundKey(kind);
  const answerSound = soundKey(card.text);
  // Câu tranh cũng tránh nhiễu đồng âm với đáp án khi người học chuyển sang nghe.
  const eligiblePools = image && kind === 'syllable'
    ? pools.map((group) => group.filter((text) => soundKey(text) !== answerSound))
    : pools;
  const pool = eligiblePools.pop() ?? [];
  const optionKey = asset?.file ? norm : soundKey;
  let selected = options(card.text, pool, choices, r, eligiblePools, optionKey);
  const minimum = Math.min(3, choices);
  if (selected.length < minimum) {
    const seen = new Set(selected.map(optionKey));
    for (const text of introFallback(kind)) {
      const candidate = optionKey(text);
      if (seen.has(candidate) || soundKey(text) === answerSound) continue;
      seen.add(candidate);
      selected.push(text);
      if (selected.length === minimum) break;
    }
    selected = shuffle(selected, r);
  }
  return {
    kind: 'choice',
    key,
    variant: image ? 'pickImage' : 'listenPick',
    prompt: t(image ? 'pickImagePrompt' : 'listenPickPrompt'),
    speak: card.sound,
    voice: card.voice,
    image,
    options: selected,
    answer: card.text,
    explanation: card.meaning ?? card.note ?? '',
  };
}

function assemblePieces(syllable: Syllable, r: () => number, lessonId?: string): Extract<ExerciseItem, { kind: 'assemble' }>['pieces'] {
  const choose = <T,>(answer: T, pool: T[], preferred: T[] = []) => {
    const distractors = shuffle(pool.filter((piece) => piece !== answer), r);
    const first = distractors.findIndex((piece) => preferred.includes(piece));
    if (first >= 2) distractors.unshift(...distractors.splice(first, 1));
    return shuffle([answer, ...distractors.slice(0, 2)], r);
  };
  const { onsets, rimes } = introPieceIds(syllable, lessonId);
  const onset = syllable.onset ?? '';
  const tones = PitchReferenceFlyweight.all().map(({ id }) => id);
  // Người học chỉ nghe: bỏ mảnh mà giọng miền này đọc giống đáp án. c/k/q, g/gh, ng/ngh giữ lại vì vần quyết định cách viết.
  const dialect = learnerDialect();
  const twins = introSpellingTwins(onset);
  const onsetSound = (id: string) => soundOf(findLetter(id)?.glyph ?? id, dialect);
  const rimeSoundOf = (id: string) => rimeSound(rimeText(id) ?? id, dialect);
  const toneSound = (id: string) => (dialect !== 'north' && id === 'nga' ? 'hoi' : id);
  return {
    onsets: choose(onset, onsets.filter((id) => twins.includes(id) || onsetSound(id) !== onsetSound(onset)), twins),
    rimes: choose(syllable.rime, rimes.filter((id) => rimeSoundOf(id) !== rimeSoundOf(syllable.rime))),
    tones: choose(syllable.tone, tones.filter((id) => toneSound(id) !== toneSound(syllable.tone))),
  };
}

/**
 * Nhiễu cho bài chọn đại từ: bỏ những cách xưng cũng chấp nhận được với cùng người nghe, để không chấm sai
 * một câu trả lời đúng: “tôi” (trung tính, lịch sự trong nhiều tình huống), cách xưng của các cặp khác có
 * cùng người nghe, và cặp “cháu”/“con” trong gia đình.
 */
function pronounDistractors(answer: string, listener: string, pairs = getHonorificPairs()): string[] {
  const listeners = new Set(listener.split('/').map(norm));
  const sameListener = pairs.filter((x) => x.listener.split('/').some((l) => listeners.has(norm(l)))).map((x) => norm(x.speaker));
  const kin = ['cháu', 'con'].includes(norm(answer)) ? ['cháu', 'con'] : [];
  const banned = new Set([...sameListener, ...kin, 'tôi']);
  return pairs.map((x) => x.speaker).filter((sp) => !banned.has(norm(sp)));
}

/** Một bên của cặp xưng hô A6 hiển thị ngắn: “thầy/cô” => “thầy”, “quý vị / các cụ” => “quý vị” */
const firstTerm = (s: string) => s.split('/')[0].trim();
const pairLabel = (speaker: string, listener: string) => `${firstTerm(speaker)} – ${firstTerm(listener)}`;

/**
 * Nhiễu cho bài xưng hô ngữ cảnh: lấy từ các cặp xưng hô đã phát hành (mặc định 20 cặp A6) nhưng bỏ cặp có thể chấp nhận được,
 * để không chấm sai câu đúng: cùng cách xưng hoặc cùng cách gọi với đáp án, cặp xưng “tôi” (trung tính), “con” khi đáp án
 * là “cháu” (nhiều nơi cháu xưng con với ông bà), và cặp bạn bè còn lại (mình – bạn ↔ tớ – cậu).
 */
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

/** Khóa ổn định của một ref: dùng cho thẻ ôn, “lỗi gần đây”, câu sai quay lại */
export function refKey(ref: ExerciseRef): string {
  switch (ref.type) {
    case 'meaning':
      return `${ref.type}:${ref.word}:${ref.dir}`;
    case 'listen':
      return `${ref.type}:${ref.word}`;
    case 'fill':
      return `${ref.type}:${ref.sentence}:${ref.blank}`;
    case 'build':
    case 'speak':
      return `${ref.type}:${ref.sentence}`;
    case 'tone':
      return `${ref.type}:${ref.tone}:${ref.word}`;
    case 'pronoun':
      return `${ref.type}:${ref.pair}`;
    case 'dialect':
      return `${ref.type}:${ref.entry}:${ref.region}`;
    case 'situation':
      return `${ref.type}:${ref.situation}`;
    case 'story':
      return `${ref.type}:${ref.story}`;
    case 'teach':
    case 'pickImage':
    case 'listenPick':
      return `${ref.type}:${ref.target.kind}:${ref.target.id}`;
    case 'assemble':
      return `${ref.type}:${ref.syllable}`;
    case 'trace':
      return `${ref.type}:${ref.glyph}`;
    case 'traceLetter':
      return `${ref.type}:${ref.letter}`;
  }
}

/** Ngược của refKey; khóa lạ/hỏng => null */
export function parseRefKey(key: string): ExerciseRef | null {
  const [type, a, b, extra] = key.split(':');
  if (!a) return null;
  switch (type) {
    case 'meaning':
      return b === 'vi-en' || b === 'en-vi' ? { type, word: a, dir: b } : null;
    case 'listen':
      return { type, word: a };
    case 'fill':
      return b !== undefined && /^\d+$/.test(b) ? { type, sentence: a, blank: Number(b) } : null;
    case 'build':
    case 'speak':
      return { type, sentence: a };
    case 'tone':
      return b ? { type, tone: a as ToneId, word: b } : null;
    case 'pronoun':
      return { type, pair: a };
    case 'dialect':
      return b === 'central' || b === 'south' ? { type, entry: a, region: b } : null;
    case 'situation':
      return { type, situation: a };
    case 'story':
      return { type, story: a };
    case 'teach':
      return extra === undefined && b && (a === 'word' || a === 'syllable' || a === 'letter' || a === 'rime')
        ? { type, target: { kind: a, id: b } } : null;
    case 'pickImage':
      return extra === undefined && b && (a === 'word' || a === 'syllable')
        ? { type, target: { kind: a, id: b } } : null;
    case 'listenPick':
      return extra === undefined && b && (a === 'syllable' || a === 'letter' || a === 'rime')
        ? { type, target: { kind: a, id: b } } : null;
    case 'assemble':
      return b === undefined ? { type, syllable: a } : null;
    case 'trace':
      // nét lạ đã có TraceExercise lo, khỏi kéo danh sách nét vào bộ chạy bài
      return b === undefined ? { type, glyph: a as TraceGlyph } : null;
    case 'traceLetter':
      return b === undefined && /^l\d+$/.test(a) ? { type, letter: a as `l${number}` } : null;
    default:
      return null;
  }
}

/** Ref có trỏ tới nội dung có thật không (khóa cũ trong “lỗi gần đây” có thể đã bị xóa khỏi kho) */
export function isResolvable(ref: ExerciseRef): boolean {
  if (ref.type === 'pickImage') return Boolean(findTeachContent(ref.target)?.image);
  try {
    buildItem(ref, 1);
    return true;
  } catch {
    return false;
  }
}

export function buildItem(ref: ExerciseRef, seed: number, choices = 4, lessonId?: string): ExerciseItem {
  const r = rng(seed);
  const key = refKey(ref);
  switch (ref.type) {
    case 'teach':
      return teachItem(ref.target, key);
    case 'trace':
      return { kind: 'trace', key, prompt: t('tracePrompt'), glyph: ref.glyph };
    case 'traceLetter':
      return { kind: 'trace', key, prompt: t('tracePrompt'), glyph: ref.letter };
    case 'pickImage':
    case 'listenPick':
      return introChoice(ref, key, choices, r);
    case 'assemble': {
      const syllable = requireEntry(findSyllable(ref.syllable), ref.syllable);
      const { onset, rime, tone, text, image } = syllable;
      return {
        kind: 'assemble', key, prompt: t('assemblePrompt'),
        target: { onset, rime, tone }, pieces: assemblePieces(syllable, r, lessonId), text, image, voice: learnerDialect(),
      };
    }
    case 'meaning': {
      const w = findWord(ref.word);
      if (!w) throw new Error(`Không có từ ${ref.word}`);
      const near = nearWords(w.id);
      const note = lang() === 'en' ? w.noteEn : w.note;
      const vi = loc(w.vi);
      const explanation = `“${vi}” = ${w.en}.${note ? ` ${note}` : ''}`;
      if (ref.dir === 'vi-en') {
        return { kind: 'choice', key, variant: 'meaning', prompt: t('qMeaningViEn', { word: vi }), speak: vi, options: options(w.en, near.map((x) => x.en), choices, r), answer: w.en, explanation, glosses: glosses(near, true) };
      }
      return { kind: 'choice', key, variant: 'meaning', prompt: t('qMeaningEnVi', { meaning: w.en }), options: options(vi, near.map((x) => loc(x.vi)), choices, r), answer: vi, explanation, glosses: glosses(near, false) };
    }
    case 'listen': {
      const w = findWord(ref.word);
      if (!w) throw new Error(`Không có từ ${ref.word}`);
      const near = nearWords(w.id);
      return {
        kind: 'choice',
        key,
        variant: 'listen',
        prompt: t('qListen'),
        glosses: glosses(near, false),
        speak: loc(w.vi),
        options: options(loc(w.vi), near.map((x) => loc(x.vi)), choices, r),
        answer: loc(w.vi),
        explanation: `“${loc(w.vi)}” = ${w.en}.`
      };
    }
    case 'fill': {
      const s = findSentence(ref.sentence);
      const tok = s?.tokens[ref.blank];
      if (!s || !tok) throw new Error(`Không có câu ${ref.sentence}#${ref.blank}`);
      const order = s.accepted[0];
      const sentence = loc(order.map((i) => s.tokens[i].text).join(' '));
      const shown = order.map((i) => (i === ref.blank ? '____' : loc(s.tokens[i].text))).join(' ');
      const pool = getAllSentences().flatMap((x) => x.tokens.filter((k) => k.tag === tok.tag).map((k) => loc(k.text)));
      return {
        kind: 'choice',
        key,
        variant: 'fill',
        prompt: t('qFill'),
        display: shown,
        hint: s.translation,
        options: options(loc(tok.text), pool, choices, r),
        answer: loc(tok.text),
        explanation: t('exFill', { sentence, translation: s.translation })
      };
    }
    case 'build': {
      const s = findSentence(ref.sentence);
      if (!s) throw new Error(`Không có câu ${ref.sentence}`);
      return { kind: 'build', key, prompt: t('qBuild', { translation: s.translation }), sentence: { ...s, tokens: s.tokens.map((k) => ({ ...k, text: loc(k.text) })) } };
    }
    case 'tone': {
      PitchReferenceFlyweight.get(ref.tone); // ném lỗi nếu thanh lạ
      return { kind: 'tone', key, prompt: t('qTone', { word: ref.word, tone: toneName(ref.tone) }), tone: ref.tone, word: ref.word };
    }
    case 'pronoun': {
      const pairs = getHonorificPairs();
      const p = lessonHonorificPair(pairs, ref.pair);
      if (!p) throw new Error(`Không có cặp ${ref.pair}`);
      const en = lang() === 'en';
      return {
        kind: 'choice',
        key,
        variant: 'pronoun',
        prompt: t('qPronoun', { relation: en && p.relationNameEn ? p.relationNameEn : p.relationName, listener: p.listener }),
        options: options(p.speaker, pronounDistractors(p.speaker, p.listener, pairs), choices, r),
        answer: p.speaker,
        explanation: `${p.example} — ${en && p.explanationEn ? p.explanationEn : p.explanation}`
      };
    }
    case 'dialect': {
      const dictionary = getDialectEntries();
      const e = lessonDialectEntry(dictionary, ref.entry, ref.region);
      if (!e || e[ref.region] === e.north) throw new Error(`Không có mục ${ref.entry}/${ref.region}`);
      const answer = e[ref.region];
      // Nhiễu: chỉ lấy từ không phải tên gọi khác của CÙNG vật ở bất kỳ miền nào
      const pool = dictionary.filter((x) => x.id !== e.id).flatMap((x) => [x[ref.region], x.north]);
      return {
        kind: 'choice',
        key,
        variant: 'dialect',
        prompt: t('qDialect', { region: t(`region.${ref.region}`), word: e.north }),
        options: options(answer, pool.filter((p) => ![e.north, e.central, e.south].map(norm).includes(norm(p))), choices, r),
        answer,
        explanation: t('exDialect', { meaning: meaningFor(e.meaning, lang()), north: e.north, central: e.central, south: e.south })
      };
    }
    case 'speak': {
      const s = findSentence(ref.sentence);
      if (!s) throw new Error(`Không có câu ${ref.sentence}`);
      return { kind: 'speak', key, prompt: t('qSpeak'), text: loc(sentenceText(s)), translation: s.translation };
    }
    case 'situation': {
      const s = findSituation(ref.situation);
      if (!s) throw new Error(`Không có tình huống ${ref.situation}`);
      const a = situationAnswer(s);
      const answer = pairLabel(a.speaker, a.listener);
      const en = lang() === 'en';
      return {
        kind: 'choice',
        key,
        variant: 'situation',
        prompt: t('qSituation'),
        display: s.scene,
        hint: en ? s.sceneEn : undefined,
        options: options(answer, situationDistractors(a.speaker, a.listener), choices, r),
        answer,
        explanation: en ? a.explanationEn : a.explanation
      };
    }
    case 'story': {
      const s = findStory(ref.story);
      if (!s) throw new Error(`Không có truyện ${ref.story}`);
      return {
        kind: 'story',
        key,
        prompt: t('qStory'),
        title: loc(s.title),
        titleEn: s.titleEn,
        lines: s.lines.map((l) => ({ speaker: l.speaker, text: loc(l.text), en: l.en })),
        questions: s.questions.map((q) => {
          const answer = loc(q.answer);
          return { question: loc(q.q), questionEn: q.qEn, answer, options: options(answer, q.distractors.map(loc), q.distractors.length + 1, r) };
        })
      };
    }
  }
}

/** Gộp điểm lần đầu, số câu bỏ qua và số câu còn lại. Phiên đã lưu có thể dùng boolean cho truyện. */
export function summarizeExercises({ firstTry, queue, skipped: skippedSlots, pos, pending }: {
  firstTry: Record<number, boolean | NonNullable<ExerciseResult['storyScore']>>;
  queue: readonly { key: string; ref: ExerciseRef; slot: number }[];
  skipped: readonly number[];
  pos: number;
  pending: readonly number[];
}) {
  let total = 0;
  let firstTryCorrect = 0;
  const mistakes = new Set<string>();
  for (const [slot, score] of Object.entries(firstTry)) {
    const ordinary = typeof score === 'boolean';
    const count = ordinary ? 1 : score.total;
    const right = ordinary ? Number(score) : score.correct;
    total += count;
    firstTryCorrect += right;
    if (right < count) mistakes.add(queue[Number(slot)]!.key);
  }
  // Bỏ qua hết thẻ tô thì bài chưa xong. Đã tô ít nhất một thẻ thì không tính các thẻ tô đã bỏ qua.
  const isTrace = (ref: ExerciseRef | undefined) => ref?.type === 'trace' || ref?.type === 'traceLetter';
  const traced = queue.some((entry, i) => i < pos && isTrace(entry.ref) && !skippedSlots.includes(entry.slot));
  const skipped = traced ? skippedSlots.filter((slot) => !isTrace(queue[slot]?.ref)).length : skippedSlots.length;
  const pendingSpeak = pending.filter((slot) => {
    const type = queue.find((entry) => entry.slot === slot)?.ref.type;
    return type === 'speak' || type === 'tone';
  }).length;
  return { total, firstTryCorrect, accuracy: total ? firstTryCorrect / total : 0, mistakes: [...mistakes], skipped, pending: pending.length, pendingSpeak };
}
