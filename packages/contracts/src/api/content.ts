import { z } from 'zod';
import { IsoDateTimeSchema } from './wire-formats.js';
import { ContentManifestSchema, CONTENT_KINDS, AUTHORING_CONTENT_KINDS, LEARNER_CONTENT_KINDS } from '../course/bundle.js';

/**
 * Hợp đồng kho nội dung, phát hành và gói nội dung (dự án "Quản trị soạn bài").
 * Mỗi task thêm schema của route mình vào tệp này trước khi viết route.
 */
export { ContentManifestSchema } from '../course/bundle.js';
export * from './contentAudio.js';

export const ContentKindSchema = z.enum(CONTENT_KINDS);
export const AuthoringContentKindSchema = z.enum(AUTHORING_CONTENT_KINDS);
export const LearnerContentKindSchema = z.enum(LEARNER_CONTENT_KINDS);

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
  reason: z.enum(['broken_ref', 'schema', 'orphan_unit', 'unknown_exercise_type', 'missing_file', 'placement_pool_too_small']),
  minimum: z.number().int().positive().optional(),
  itemId: z.string().optional(),
  label: z.string().optional(),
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

const ReleaseVersionSchema = z.number().int().min(1).max(2_147_483_647);
const ReleaseItemSchema = z.object({ id: z.string(), label: z.string() });
export const ReleasePreviewSchema = z.object({
  changedUnits: z.array(ReleaseItemSchema),
  added: z.array(ReleaseItemSchema),
  deprecated: z.array(ReleaseItemSchema),
  excluded: z.array(PublishExcludedSchema.extend({ label: z.string() })),
  errors: z.array(PublishErrorSchema),
  sharedChanged: z.boolean(),
  appPagesChanged: z.boolean().optional(),
});
export const ReleaseHistorySchema = z.object({
  items: z.array(z.object({
    version: ReleaseVersionSchema,
    publishedAt: IsoDateTimeSchema,
    publishedByShort: z.string().nullable(),
    rolledBackFrom: ReleaseVersionSchema.nullable(),
  })),
});
export const RollbackParamsSchema = z.object({
  version: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(ReleaseVersionSchema),
});
export const RollbackResultSchema = z.object({ version: ReleaseVersionSchema });
export type ReleasePreview = z.infer<typeof ReleasePreviewSchema>;
export type ReleaseHistory = z.infer<typeof ReleaseHistorySchema>;
export type RollbackResult = z.infer<typeof RollbackResultSchema>;

export const ContentManifestResponseSchema = ContentManifestSchema;

// ---------- API soạn và duyệt (Task 7), dưới /admin/v1/content ----------

export const ContentStatusSchema = z.enum(['draft', 'in_review', 'approved', 'rejected', 'superseded']);
export const ContentOriginSchema = z.enum(['manual', 'import:xlsx', 'import:csv', 'import:zip', 'import:json', 'import:ai', 'seed']);

/** GET /items?kind=&status=&q=&origin=&limit=&offset= — `q` tìm không dấu trên mã và mọi chữ trong nội dung. */
export const ContentItemsQuerySchema = z.object({
  kind: ContentKindSchema.optional(),
  status: ContentStatusSchema.optional(),
  origin: ContentOriginSchema.optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number<number | string>().int().min(1).max(500).default(100),
  offset: z.coerce.number<number | string>().int().min(0).default(0)
});

export const ContentItemSummarySchema = z.object({
  id: z.string(),
  kind: ContentKindSchema,
  rev: z.number().int().min(1),
  status: ContentStatusSchema,
  origin: ContentOriginSchema,
  /** nhãn ngắn để hiện trong danh sách (chữ tiếng Việt / tiêu đề / mã) */
  label: z.string(),
  editedAt: z.string(),
  deprecated: z.boolean(),
  /** mục đã có bản duyệt (bản đang sửa chỉ là nháp sửa dở của nó) */
  hasApproved: z.boolean()
});
export const ContentItemsResponseSchema = z.object({ items: z.array(ContentItemSummarySchema), total: z.number().int().min(0) });

export const ContentHashSchema = z.string().regex(/^[a-f0-9]{64}$/);

export const ContentEntrySchema = z.object({
  id: z.string(),
  kind: ContentKindSchema,
  rev: z.number().int().min(1),
  status: ContentStatusSchema,
  origin: ContentOriginSchema,
  /** Băm ổn định của bản ghi (id, rev, trạng thái, nội dung) — gửi kèm khi sửa/duyệt để chặn bản đã cũ. */
  hash: ContentHashSchema,
  doc: z.unknown().optional(),
  editedByShort: z.string().nullable(),
  editedAt: z.string(),
  reviewedByShort: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  rejectReason: z.string().nullable(),
  deprecated: z.boolean()
});
export type ContentEntry = z.infer<typeof ContentEntrySchema>;

export const ContentDeprecateResponseSchema = z.discriminatedUnion('removed', [
  z.object({ removed: z.literal(true) }),
  z.object({ removed: z.literal(false), entry: ContentEntrySchema })
]);
export type ContentDeprecateResponse = z.infer<typeof ContentDeprecateResponseSchema>;

/** GET /items/:id — bản hiện tại, bản đã duyệt (nếu có) và mọi bản cũ (mới nhất trước). */
export const ContentItemDetailSchema = z.object({
  current: ContentEntrySchema,
  approved: ContentEntrySchema.nullable(),
  revisions: z.array(ContentEntrySchema)
});

/** POST /items — `doc` không mang `id` / `reviewed`: máy chủ tự đặt. */
export const ContentCreateRequestSchema = z.object({ kind: ContentKindSchema.exclude(['course']), doc: z.record(z.string(), z.unknown()) });
export const AuthoringContentItemsQuerySchema = ContentItemsQuerySchema.extend({ kind: AuthoringContentKindSchema.optional() });
export const AuthoringContentItemsResponseSchema = ContentItemsResponseSchema.extend({
  items: z.array(ContentItemSummarySchema.extend({ kind: AuthoringContentKindSchema })),
});
export const AuthoringContentEntrySchema = ContentEntrySchema.extend({ kind: AuthoringContentKindSchema });
export type AuthoringContentEntry = z.infer<typeof AuthoringContentEntrySchema>;
export const AuthoringContentItemDetailSchema = ContentItemDetailSchema.extend({
  current: AuthoringContentEntrySchema,
  approved: AuthoringContentEntrySchema.nullable(),
  revisions: z.array(AuthoringContentEntrySchema),
});
export const AuthoringContentCreateRequestSchema = ContentCreateRequestSchema.extend({ kind: AuthoringContentKindSchema.exclude(['course']) });
export const AuthoringContentDeprecateResponseSchema = z.discriminatedUnion('removed', [
  z.object({ removed: z.literal(true) }),
  z.object({ removed: z.literal(false), entry: AuthoringContentEntrySchema }),
]);
export const ContentUpdateRequestSchema = z.object({
  doc: z.record(z.string(), z.unknown()),
  baseRev: z.number().int().min(1),
  baseHash: ContentHashSchema,
});
export const ContentRejectRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) });
export const ContentBaseHashRequestSchema = z.object({ baseHash: ContentHashSchema });
export const ContentItemRejectRequestSchema = z.object({
  baseHash: ContentHashSchema,
  reason: z.string().trim().min(1).max(500),
});
export const ContentIdParamsSchema = z.object({ id: z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/) });

export const FluentSearchQuerySchema = z.object({ q: z.string().trim().max(100).prefault('') }).strict();
const FluentNameSchema = z.string().min(1).max(120);
export const FluentNameParamsSchema = z.object({ fluentName: FluentNameSchema }).strict();
export const FluentSearchResponseSchema = z.object({
  items: z.array(FluentNameParamsSchema).max(50),
});

const MediaAltSchema = z.object({
  altVi: z.string().trim().min(1).max(250),
  altEn: z.string().trim().min(1).max(250),
});
export const FluentMediaRequestSchema = MediaAltSchema.extend({ fluentName: FluentNameSchema }).strict();
export const UploadMediaFieldsSchema = MediaAltSchema.strict();
export type FluentMediaRequest = z.infer<typeof FluentMediaRequestSchema>;
export type UploadMediaFields = z.infer<typeof UploadMediaFieldsSchema>;

export const ContentWriteErrorSchema = z.object({
  error: z.enum(['invalid_request', 'not_found', 'stale', 'self_review', 'bad_state', 'schema', 'broken_ref', 'in_use', 'forbidden',
    'image_too_large', 'unsupported_image', 'invalid_image', 'invalid_image_fields', 'content_storage_full', 'intro_dialect',
    'missing_file']),
  issues: z.array(z.unknown()).optional(),
  refs: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
  file: z.string().optional(),
  currentRev: z.number().int().min(1).optional(),
  currentHash: ContentHashSchema.optional(),
});
