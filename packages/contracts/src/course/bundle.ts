import { z } from 'zod';
import { IsoDateTimeSchema } from '../api/wire-formats.js';
import {
  AppPageSchema, CultureCardSchema, DeprecatedLearnerIdsSchema, DialectEntrySchema, ExtraAppPageSchema, HonorificPairSchema,
  PitchReferenceSchema, RoleplayScenarioFieldsSchema, RoleplayScenarioSchema, matchingTasks,
  PlacementBankQuestionSchema, PlacementQuestionFieldsSchema, placementAnswer, ToneSetFieldsSchema,
} from './learner-content.js';
import {
  CourseSchema,
  CourseWordSchema,
  DialogueSchema,
  LetterSchema,
  MediaAssetSchema,
  RimeSchema,
  SentenceBankSchema,
  SituationSchema,
  StorySchema,
  SyllableSchema,
  UnitSchema,
} from './schema.js';

/** Các loại mục nội dung soạn được trên trang quản trị. */
export const CONTENT_KINDS = [
  'course',
  'unit',
  'word',
  'sentence',
  'letter',
  'rime',
  'syllable',
  'media',
  'situation',
  'story',
  'dialogue',
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const LEARNER_CONTENT_KINDS = [
  'roleplay_scenario',
  'culture_card',
  'honorific_pair',
  'dialect_entry',
  'app_page',
  'placement_question',
  'tone_set',
  'pitch_reference',
] as const;
export const AUTHORING_CONTENT_KINDS = [...CONTENT_KINDS, ...LEARNER_CONTENT_KINDS] as const;
export type AuthoringContentKind = (typeof AUTHORING_CONTENT_KINDS)[number];

/**
 * Tiền tố mã cấp mới. `course` chỉ có một mục `vi-a1`, không cấp mã. Câu cũ `s*` giữ mã cũ; câu mới luôn `cs*`.
 * `dialogue` dùng `d*`: phương ngữ gốc đang chiếm `d1..d30`, nên `allocateId` bỏ qua mọi mã đã bị bất kỳ loại nào chiếm.
 */
export const ID_PREFIX: Record<Exclude<AuthoringContentKind, 'course'>, string> = {
  unit: 'u',
  word: 'w',
  sentence: 'cs',
  letter: 'l',
  rime: 'r',
  syllable: 'y',
  media: 'm',
  situation: 'hs',
  story: 'st',
  dialogue: 'd',
  roleplay_scenario: 'sc-',
  culture_card: 'cc-',
  honorific_pair: 'hp-',
  dialect_entry: 'de-',
  app_page: 'page-',
  placement_question: 'pq-',
  tone_set: 'ts-',
  pitch_reference: 'pr-',
};

/** Thứ tự unit được lưu bền thành một mục `course` (sửa, duyệt, phát hành như mọi mục khác). */
export const CourseOrderSchema = z.object({
  id: z.literal('vi-a1'),
  unitIds: z.array(z.string()).min(1),
});
export type CourseOrder = z.infer<typeof CourseOrderSchema>;

const SCHEMAS = {
  course: CourseOrderSchema,
  unit: UnitSchema,
  word: CourseWordSchema,
  sentence: SentenceBankSchema,
  letter: LetterSchema,
  rime: RimeSchema,
  syllable: SyllableSchema,
  media: MediaAssetSchema,
  situation: SituationSchema,
  story: StorySchema,
  dialogue: DialogueSchema,
  roleplay_scenario: RoleplayScenarioFieldsSchema,
  culture_card: CultureCardSchema,
  honorific_pair: HonorificPairSchema,
  dialect_entry: DialectEntrySchema,
  app_page: AppPageSchema,
  placement_question: PlacementQuestionFieldsSchema,
  tone_set: ToneSetFieldsSchema,
  pitch_reference: PitchReferenceSchema,
} as const satisfies Record<AuthoringContentKind, z.ZodObject>;

/** Schema đầy đủ của một mục theo loại. */
export function schemaFor(kind: Exclude<AuthoringContentKind, 'placement_question'>): z.ZodObject;
export function schemaFor(kind: AuthoringContentKind): z.ZodType;
export function schemaFor(kind: AuthoringContentKind): z.ZodType {
  return kind === 'placement_question' ? PlacementBankQuestionSchema : SCHEMAS[kind];
}

export const hasReviewedField = (kind: AuthoringContentKind) => 'reviewed' in SCHEMAS[kind].shape;

/** Như `schemaFor` nhưng bỏ `id` và `reviewed`: máy chủ luôn tự đặt hai trường này (mục mới, dòng nhập không có mã). */
export function draftSchemaFor(kind: AuthoringContentKind): z.ZodType<any> {
  const schema: z.ZodObject = SCHEMAS[kind];
  const mask: Record<string, true> = { id: true };
  if (hasReviewedField(kind)) mask.reviewed = true;
  if (kind === 'placement_question') {
    return PlacementQuestionFieldsSchema.omit({ id: true, reviewed: true }).refine(placementAnswer.check, placementAnswer.issue);
  }
  if (kind === 'roleplay_scenario') {
    return RoleplayScenarioFieldsSchema.omit({ id: true, reviewed: true }).refine(matchingTasks.check, matchingTasks.issue);
  }
  return schema.omit(mask as any);
}

export const ContentBundleSchema = z.object({
  course: CourseSchema,
  words: z.array(CourseWordSchema),
  sentences: z.array(SentenceBankSchema),
  letters: z.array(LetterSchema),
  rimes: z.array(RimeSchema),
  syllables: z.array(SyllableSchema),
  media: z.array(MediaAssetSchema),
  situations: z.array(SituationSchema),
  stories: z.array(StorySchema),
  dialogues: z.array(DialogueSchema),
  roleplayScenarios: z.array(RoleplayScenarioSchema).optional(),
  cultureCards: z.array(CultureCardSchema).optional(),
  honorificPairs: z.array(HonorificPairSchema).optional(),
  dialectEntries: z.array(DialectEntrySchema).optional(),
  appPages: z.array(AppPageSchema).optional(),
  toneSets: z.array(ToneSetFieldsSchema).optional(),
  pitchReferences: z.array(PitchReferenceSchema).optional(),
  deprecatedLearnerIds: DeprecatedLearnerIdsSchema.optional(),
});
export type ContentBundle = z.infer<typeof ContentBundleSchema>;

/** Snapshot trong Gateway. Hai trường xếp lớp chỉ được lưu trong DB. */
export const AuthoringBundleSchema = ContentBundleSchema.extend({
  placementQuestions: z.array(PlacementBankQuestionSchema).optional(),
  deprecatedPlacementIds: z.array(PlacementQuestionFieldsSchema.shape.id).optional(),
});
export type AuthoringBundle = z.infer<typeof AuthoringBundleSchema>;

/** Gói của một unit: unit + các mục chỉ unit đó tham chiếu. */
export const UnitPackSchema = z.object({
  unit: UnitSchema,
  items: ContentBundleSchema.omit({ course: true }).partial(),
});
export type UnitPack = z.infer<typeof UnitPackSchema>;

/** Phần dùng chung: mọi câu `s*`, mục ≥ 2 unit tham chiếu hoặc không unit nào tham chiếu. */
export const SharedPackSchema = ContentBundleSchema.omit({ course: true }).extend({
  extraAppPages: z.array(ExtraAppPageSchema).optional(),
}).partial();
export type SharedPack = z.infer<typeof SharedPackSchema>;

const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/);

export const ContentManifestSchema = z.object({
  version: z.number().int().min(1),
  publishedAt: IsoDateTimeSchema,
  units: z.record(
    z.string(),
    z.object({
      hash: sha256Hex,
      /** vị trí unit trong `course.unitIds` của bản phát hành */
      order: z.number().int().nonnegative(),
      lessons: z.record(z.string(), z.number().int().nonnegative()),
      /** build tối thiểu của bộ kiểm tra vượt unit */
      testOut: z.number().int().nonnegative(),
    }),
  ),
  shared: z.object({ hash: sha256Hex }),
});
export type ContentManifest = z.infer<typeof ContentManifestSchema>;
