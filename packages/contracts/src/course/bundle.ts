import { z } from 'zod';
import { IsoDateTimeSchema } from '../api/wire-formats.js';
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

/** Tiền tố mã cấp mới. `course` chỉ có một mục `vi-a1`, không cấp mã. Câu cũ `s*` giữ mã cũ; câu mới luôn `cs*`. */
export const ID_PREFIX: Record<Exclude<ContentKind, 'course'>, string> = {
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
} as const satisfies Record<ContentKind, z.ZodObject>;

/** Schema đầy đủ của một mục theo loại. */
export function schemaFor(kind: ContentKind): z.ZodObject {
  return SCHEMAS[kind];
}

/** Như `schemaFor` nhưng bỏ `id` và `reviewed`: máy chủ luôn tự đặt hai trường này (mục mới, dòng nhập không có mã). */
export function draftSchemaFor(kind: ContentKind): z.ZodType<any> {
  const schema: z.ZodObject = SCHEMAS[kind];
  const mask: Record<string, true> = { id: true };
  if ('reviewed' in schema.shape) mask.reviewed = true;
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
});
export type ContentBundle = z.infer<typeof ContentBundleSchema>;

/** Gói của một unit: unit + các mục chỉ unit đó tham chiếu. */
export const UnitPackSchema = z.object({
  unit: UnitSchema,
  items: ContentBundleSchema.omit({ course: true }).partial(),
});
export type UnitPack = z.infer<typeof UnitPackSchema>;

/** Phần dùng chung: mọi câu `s*`, mục ≥ 2 unit tham chiếu hoặc không unit nào tham chiếu. */
export const SharedPackSchema = ContentBundleSchema.omit({ course: true }).partial();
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
