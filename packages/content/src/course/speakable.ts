/**
 * Danh sách văn bản cần đọc của một gói âm thanh (unit × miền) — NGUỒN DUY NHẤT cho script dựng sẵn TTS (Gateway)
 * và cho client tra gói (packages/exercises). Văn bản đã đổi từ theo miền (A7) trừ từ của bài luyện thanh.
 */
import { DIALECT_DICTIONARY, localizeText, type Dialect } from '../dialects/dialectMap.js';
import { findSentence, findWord, sentenceText, type ExerciseRef, type Unit } from './course.js';
import { getAllSentences, getCourse, getCourseWords, getStories, getSituations } from '../source.js';
import { findSyllable, findTeachContent } from './intro.js';
import { TONE_SETS } from '../pitch/toneSets.js';
import { PitchReferenceFlyweight } from '../pitch/PitchReferenceFlyweight.js';
import { findStory } from './stories.js';
import { dialogueForLesson } from './dialogues.js';
import { HONORIFIC_PAIRS_20, HonorificInterpreter, type ContextExpression } from '../honorifics/HonorificInterpreter.js';

export const SPEECH_PREVIEW_TEXT = 'Xin chào, mình là Bé Cu Tít. Hôm nay mình cùng học tiếng Việt nhé!';

const toneTexts = () => TONE_SETS.flatMap((set) => Object.values(set.forms).map((form) => form!.vi));

function honorificTexts(): string[] {
  const interpreter = new HonorificInterpreter();
  const texts = new Set(HONORIFIC_PAIRS_20.map((pair) => pair.example));
  const add = (context: ContextExpression) => texts.add(interpreter.interpret(context).sampleSentence);
  for (const listenerGender of [undefined, 'male', 'female'] as const) {
    for (const speakerGender of [undefined, 'male', 'female'] as const) {
      const gender = { listenerGender, speakerGender };
      for (const pair of HONORIFIC_PAIRS_20) add({ ...pair, ...gender, pairId: pair.id });
      // Tuổi đại diện cho các nhánh theo tuổi người nghe và chênh lệch tuổi của A6.
      for (const relation of ['kin', 'social', 'teacher_student', 'stranger', 'work', 'civic', 'traditional'] as const) {
        for (const formality of ['formal', 'polite', 'intimate'] as const) {
          for (const listenerAge of [48, 50, 65, 70, 75]) {
            for (const difference of [-18, -3, 0, 1, 3, 18, 20, 25, 40]) {
              add({ ...gender, relation, formality, listenerAge, speakerAge: listenerAge - difference });
            }
          }
        }
      }
    }
  }
  return [...texts];
}

function commonTexts(): string[] {
  const dialects = ['north', 'central', 'south'] as const;
  const localized = (text: string) => dialects.map((dialect) => localizeText(text, dialect));
  return [
    SPEECH_PREVIEW_TEXT,
    ...honorificTexts(),
    ...DIALECT_DICTIONARY.flatMap(({ north, central, south }) => [north, central, south]),
    ...toneTexts(),
    ...PitchReferenceFlyweight.all().map((tone) => tone.syllable),
    ...getCourseWords().flatMap((word) => localized(word.vi)),
    ...getAllSentences().flatMap((sentence) => [
      ...sentence.tokens.map((token) => token.text),
      ...sentence.accepted.flatMap((order) => {
        const text = order.map((index) => sentence.tokens[index].text).join(' ');
        return [text, ...localized(text)];
      })
    ]),
    // Trả lời sai bài tình huống có thể lưu phần mô tả lên mặt trước thẻ ôn có nút nghe.
    ...getSituations().map((situation) => situation.scene),
    ...getStories().flatMap((story) => [
      ...story.lines.flatMap((line) => localized(line.text)),
      ...story.questions.flatMap((question) => dialects.map((dialect) =>
        `${localizeText(story.title, dialect)} — ${localizeText(question.q, dialect)}`))
    ])
  ];
}

const VIETNAMESE_MARKS = /[đ\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323]/i;
const COMMON_ENGLISH = /\b(?:are|could|does|from|good|have|he|hello|his|how|i|is|my|please|she|thank|thanks|that|the|their|them|these|they|this|those|was|we|were|what|where|which|who|will|with|would|you|your)\b/i;

/** Lọc câu có dấu hiệu rõ là tiếng Anh, giữ từ/âm tiết gốc không dấu của tiếng Việt. */
export function isVietnameseSpeakable(text: string): boolean {
  const words = text.match(/\p{L}+/gu) ?? [];
  if (!text.trim()) return false;
  if (VIETNAMESE_MARKS.test(text.normalize('NFD'))) return true;
  if (words.length === 1) return !/^(?:hello|please)$/i.test(words[0]);
  return !COMMON_ENGLISH.test(text);
}

const unique = (texts: string[]) => [...new Set(texts.map((text) => text.normalize('NFC').trim()).filter(isVietnameseSpeakable))];

function textsOf(ref: ExerciseRef, dialect: Dialect): string[] {
  switch (ref.type) {
    case 'meaning':
    case 'listen': {
      const w = findWord(ref.word);
      return w ? [localizeText(w.vi, dialect)] : [];
    }
    case 'build':
    case 'fill':
    case 'speak': {
      const s = findSentence(ref.sentence);
      return s ? [localizeText(sentenceText(s), dialect)] : [];
    }
    case 'tone':
      return [ref.word.normalize('NFC')];
    case 'story':
      // mỗi câu thoại một tệp: trình phát tra đúng chuỗi localizeText(câu, miền)
      return findStory(ref.story)?.lines.map((l) => localizeText(l.text, dialect)) ?? [];
    case 'teach':
    case 'listenPick':
    case 'pickImage': {
      const content = findTeachContent(ref.target);
      if (!content) return [];
      const { text, sound } = content;
      if (ref.target.kind === 'word') return [localizeText(text, dialect)];
      if (sound) return [sound, text];
      return [text];
    }
    case 'assemble': {
      const syllable = findSyllable(ref.syllable);
      return syllable ? [syllable.text] : [];
    }
    default:
      return [];
  }
}

/** Gói âm thanh của mọi unit, kể cả Nhập môn, dùng miền người học chọn. */
export function packDialect(_unit: Unit, dialect: Dialect): Dialect {
  return dialect;
}

/**
 * Văn bản đọc của gói `pack` cho miền `dialect`, bỏ trùng theo NFC, giữ thứ tự xuất hiện.
 * `pack` = id unit (vd. "u1"), "tones" (phòng tập thanh điệu) hoặc "chung" (ngoài bài học).
 */
export function speakableTexts(pack: string, dialect: Dialect): string[] {
  if (pack === 'tones') return unique(toneTexts());
  if (pack === 'chung') return unique(commonTexts());
  const unit = getCourse().units.find((u) => u.id === pack);
  if (!unit || unit.inactive || packDialect(unit, dialect) !== dialect) return [];
  const activeLessons = unit.lessons.filter((l) => !l.inactive);
  if (!activeLessons.length) return [];
  const refs = [...activeLessons.flatMap((l) => l.exercises), ...unit.testOut];
  // Màn tình huống gọi playText đúng chuỗi localizeText này (khớp theo lesson.roleplay như app).
  const dialogueTexts = activeLessons.flatMap((lesson) => {
    const dialogue = dialogueForLesson(unit.id, lesson, { includeUnreviewed: false });
    return dialogue
      ? dialogue.nodes.flatMap((node) => [
          localizeText(node.cutit, dialect),
          ...node.options.map((option) => localizeText(option.text, dialect))
        ])
      : [];
  });
  return unique([...refs.flatMap((r) => textsOf(r, dialect)), ...dialogueTexts]);
}
