import { z } from 'zod';
import { ContentManifestSchema, CONTENT_KINDS } from '../course/bundle.js';

/**
 * Hợp đồng kho nội dung, phát hành và gói nội dung (dự án "Quản trị soạn bài").
 * Mỗi task thêm schema của route mình vào tệp này trước khi viết route.
 */
export { ContentManifestSchema } from '../course/bundle.js';

export const ContentKindSchema = z.enum(CONTENT_KINDS);

// GET /v1/content/packs/:hash.json — hash sha256 hex của thân gói (công khai, immutable)
export const ContentPackParamsSchema = z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/) });

// kết quả phát hành (Task 4)
export const PublishExcludedSchema = z.object({
  unitId: z.string().optional(),
  lessonId: z.string().optional(),
  /** mục không phải bài (từ, âm tiết, tranh...) bị loại vì trỏ tới mục chưa duyệt */
  itemId: z.string().optional(),
  reason: z.literal('unapproved_ref'),
});
export const PublishErrorSchema = z.object({
  from: z.string(),
  to: z.string(),
  reason: z.enum(['broken_ref', 'schema', 'orphan_unit', 'unknown_exercise_type']),
});
export const PublishResultSchema = z.object({
  version: z.number().int().min(1),
  excluded: z.array(PublishExcludedSchema),
});
export const PublishFailureSchema = z.object({
  error: z.literal('publish_blocked'),
  errors: z.array(PublishErrorSchema),
});
export type PublishResult = z.infer<typeof PublishResultSchema>;
export type PublishFailure = z.infer<typeof PublishFailureSchema>;

export const ContentManifestResponseSchema = ContentManifestSchema;
