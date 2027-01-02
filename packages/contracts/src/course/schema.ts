import { z } from 'zod';
import { TraceGuideSchema } from './traceGuide.js';

export const ToneIdSchema = z.enum(['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang']);

/** Nét mẫu có sẵn để tô: 29 chữ cái thường theo thứ tự bảng chữ cái, rồi 5 dấu thanh. */
export const TRACE_GLYPHS = [
  'a', 'ă', 'â', 'b', 'c', 'd', 'đ', 'e', 'ê', 'g', 'h', 'i', 'k', 'l', 'm', 'n', 'o', 'ô', 'ơ', 'p', 'q', 'r', 's',
  't', 'u', 'ư', 'v', 'x', 'y', 'huyen', 'sac', 'hoi', 'nga', 'nang',
] as const;
export type TraceGlyph = (typeof TRACE_GLYPHS)[number];
const letterId = z.string().regex(/^l\d+$/);
const rimeId = z.string().regex(/^r\d+$/);
export const isTraceLetter = (target: unknown): target is `l${number}` => typeof target === 'string' && /^l\d+$/.test(target);
export const TraceTargetSchema = z.union([z.enum(TRACE_GLYPHS), z.custom<`l${number}`>(isTraceLetter)]);

export const TeachTargetSchema = z.object({
  kind: z.enum(['word', 'syllable', 'letter', 'rime']),
  id: z.string(),
});

export const ExerciseRefSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('meaning'), word: z.string(), dir: z.enum(['vi-en', 'en-vi']) }),
  z.object({ type: z.literal('listen'), word: z.string() }),
  z.object({ type: z.literal('fill'), sentence: z.string(), blank: z.number().int().nonnegative() }),
  z.object({ type: z.literal('build'), sentence: z.string() }),
  z.object({ type: z.literal('tone'), tone: ToneIdSchema, word: z.string() }),
  z.object({ type: z.literal('pronoun'), pair: z.string() }),
  z.object({ type: z.literal('dialect'), entry: z.string(), region: z.enum(['central', 'south']) }),
  z.object({ type: z.literal('speak'), sentence: z.string() }),
  z.object({ type: z.literal('situation'), situation: z.string() }),
  z.object({ type: z.literal('story'), story: z.string() }),
  z.object({ type: z.literal('teach'), target: TeachTargetSchema }),
  z.object({
    type: z.literal('pickImage'),
    target: TeachTargetSchema.extend({ kind: z.enum(['word', 'syllable']) }),
  }),
  z.object({
    type: z.literal('listenPick'),
    target: TeachTargetSchema.extend({ kind: z.enum(['syllable', 'letter', 'rime']) }),
  }),
  z.object({ type: z.literal('assemble'), syllable: z.string() }),
  z.object({ type: z.literal('trace'), glyph: z.enum(TRACE_GLYPHS) }),
  /** Dạng riêng cho nét chữ mới do quản trị soạn để app RN 1.1.0 (chỉ hiểu TRACE_GLYPHS ở dạng trace) bỏ qua an toàn. */
  z.object({ type: z.literal('traceLetter'), letter: z.custom<`l${number}`>(isTraceLetter) }),
]);

export const CourseWordSchema = z.object({
  id: z.string(),
  vi: z.string(),
  en: z.string(),
  note: z.string().optional(),
  noteEn: z.string().optional(),
  image: z.string().optional(),
  reviewed: z.boolean(),
});

export const LessonSchema = z.object({
  id: z.string(),
  title: z.string(),
  titleEn: z.string(),
  roleplay: z.string().optional(),
  inactive: z.literal(true).optional(),
  exercises: z.array(ExerciseRefSchema),
});

export const UnitSchema = z.object({
  id: z.string(),
  level: z.literal('A1'),
  group: z.literal('intro').optional(),
  title: z.string(),
  titleEn: z.string(),
  icon: z.string(),
  reviewed: z.boolean(),
  inactive: z.literal(true).optional(),
  lessons: z.array(LessonSchema),
  testOut: z.array(ExerciseRefSchema),
  dialectNotes: z.array(z.string()).optional(),
});

export const CourseSchema = z.object({
  id: z.string(),
  units: z.array(UnitSchema),
});

export const LetterSchema = z.object({
  id: letterId,
  glyph: z.string(),
  kind: z.enum(['vowel', 'consonant', 'digraph']),
  sound: z.string(),
  nameAlt: z.string().optional(),
  spellingNote: z.string().optional(),
  spellingNoteEn: z.string().optional(),
  traceGuide: TraceGuideSchema.optional(),
  reviewed: z.boolean(),
});

export const RimeSchema = z.object({
  id: rimeId,
  text: z.string(),
  regionNote: z.string().optional(),
  regionNoteEn: z.string().optional(),
  reviewed: z.boolean(),
});

export const SyllableSchema = z.object({
  id: z.string().regex(/^y\d+$/),
  text: z.string(),
  onset: letterId.nullable(),
  rime: z.union([rimeId, letterId]),
  tone: ToneIdSchema,
  en: z.string().optional(),
  image: z.string().optional(),
  reviewed: z.boolean(),
});

export const MediaAssetSchema = z.object({
  id: z.string().regex(/^m\d+$/),
  kind: z.literal('image'),
  source: z.enum(['fluent', 'ai', 'other']).optional(),
  license: z.string().optional(),
  credit: z.string().optional(),
  fluentName: z.string().optional(),
  altVi: z.string(),
  altEn: z.string(),
  /** tên tệp bất biến trong `content/media/` (băm nội dung + đuôi); liên kết bền từ mã tranh tới tệp */
  file: z
    .string()
    .regex(/^[a-f0-9]{64}\.(svg|webp)$/)
    .optional(),
  reviewed: z.boolean(),
});

export const SentenceBankSchema = z.object({
  id: z.string(),
  level: z.number().int(),
  topic: z.string(),
  tokens: z.array(z.object({ text: z.string(), tag: z.string() })),
  accepted: z.array(z.array(z.number().int().nonnegative())),
  translation: z.string(),
  reviewed: z.boolean(),
  /** Hiện ở màn Ghép câu (M8). Vắng = mặc định theo loại mã (`s*` hiện, `cs*` ẩn) để giữ nguyên tập cũ. */
  showInBuilder: z.boolean().optional(),
});

export const StorySchema = z.object({
  id: z.string(),
  unit: z.string(),
  title: z.string(),
  titleEn: z.string(),
  reviewed: z.boolean(),
  lines: z.array(z.object({ speaker: z.string(), text: z.string(), en: z.string() })),
  questions: z.array(
    z.object({ q: z.string(), qEn: z.string(), answer: z.string(), distractors: z.array(z.string()) }),
  ),
});

const ContextSchema = z.object({
  speakerAge: z.number(),
  listenerAge: z.number(),
  relation: z.enum(['kin', 'social', 'teacher_student', 'stranger', 'work', 'civic', 'traditional']),
  listenerGender: z.enum(['male', 'female', 'neutral']).optional(),
  formality: z.enum(['formal', 'polite', 'intimate']).optional(),
  speakerGender: z.enum(['male', 'female']).optional(),
});

export const SituationSchema = z.object({
  id: z.string(),
  scene: z.string(),
  sceneEn: z.string(),
  context: ContextSchema,
  a6: z.object({
    speaker: z.string(),
    listener: z.string(),
    pairId: z.string(),
    explanation: z.string(),
    explanationEn: z.string(),
  }),
  reviewed: z.boolean(),
});

const PronounsSchema = z.object({ speaker: z.string(), listener: z.string() });

export const DialogueSchema = z.object({
  id: z.string(),
  unit: z.string(),
  aiScenarioId: z.string(),
  title: z.string(),
  titleEn: z.string(),
  start: z.string(),
  reviewed: z.boolean(),
  nodes: z.array(
    z.object({
      id: z.string(),
      cutit: z.string(),
      cutitEn: z.string(),
      context: ContextSchema.optional(),
      a6: PronounsSchema.optional(),
      options: z.array(
        z.object({ text: z.string(), textEn: z.string(), next: z.string(), a6: PronounsSchema.optional() }),
      ),
    }),
  ),
});

export type ExerciseRef = z.infer<typeof ExerciseRefSchema>;
export type CourseWord = z.infer<typeof CourseWordSchema>;
export type Lesson = z.infer<typeof LessonSchema>;
export type Unit = z.infer<typeof UnitSchema>;
export type Course = z.infer<typeof CourseSchema>;
export type Letter = z.infer<typeof LetterSchema>;
export type Rime = z.infer<typeof RimeSchema>;
export type Syllable = z.infer<typeof SyllableSchema>;
export type MediaAsset = z.infer<typeof MediaAssetSchema>;
export type TeachTarget = z.infer<typeof TeachTargetSchema>;
export type SentenceBankItem = z.infer<typeof SentenceBankSchema>;
export type Story = z.infer<typeof StorySchema>;
export type Situation = z.infer<typeof SituationSchema>;
export type Dialogue = z.infer<typeof DialogueSchema>;
