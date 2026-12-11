import { z } from 'zod';

export const ToneIdSchema = z.enum(['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang']);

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
  lessons: z.array(LessonSchema),
  testOut: z.array(ExerciseRefSchema),
  dialectNotes: z.array(z.string()).optional(),
});

export const CourseSchema = z.object({
  id: z.string(),
  units: z.array(UnitSchema),
});

const letterId = z.string().regex(/^l\d+$/);
const rimeId = z.string().regex(/^r\d+$/);

export const LetterSchema = z.object({
  id: letterId,
  glyph: z.string(),
  kind: z.enum(['vowel', 'consonant', 'digraph']),
  sound: z.string(),
  nameAlt: z.string().optional(),
  spellingNote: z.string().optional(),
  spellingNoteEn: z.string().optional(),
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
  source: z.enum(['fluent', 'ai', 'other']),
  license: z.string(),
  credit: z.string(),
  fluentName: z.string().optional(),
  altVi: z.string(),
  altEn: z.string(),
  reviewed: z.boolean(),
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
