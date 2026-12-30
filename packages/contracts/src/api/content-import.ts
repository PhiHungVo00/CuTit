import { z } from 'zod';
import { UuidSchema } from './wire-formats.js';
import { ContentBundleSchema, UnitPackSchema } from '../course/bundle.js';
import { CourseWordSchema, ExerciseRefSchema, SentenceBankSchema } from '../course/schema.js';
import { ContentKindSchema } from './content.js';

// Subpath quản trị riêng để schema nhập/xuất không nằm trong gói ứng dụng học.
const RowNumber = z.number().int().min(1).max(1000);
const Doc = z.record(z.string(), z.unknown());
const Row = z.object({ row: RowNumber, id: z.string(), kind: ContentKindSchema });
export const ContentImportFormatSchema = z.enum(['json', 'csv', 'xlsx', 'zip', 'docx', 'pdf', 'txt']);
/** Định dạng tài liệu đọc bằng AI (Task 15): chỉ bật khi `CONTENT_AI_IMPORT_ENABLED=true`. `txt` = văn bản dán. */
export const ContentImportAiFormatSchema = z.enum(['docx', 'pdf', 'txt']);
export type ContentImportAiFormat = z.infer<typeof ContentImportAiFormatSchema>;
export const ContentImportAiQuotaError = 'ai_import_quota';
export const ContentImportTemplateSchema = z.enum(['word', 'sentence']);
export const ContentImportTableFormatSchema = z.enum(['xlsx', 'csv']);
export type ContentImportFormat = z.infer<typeof ContentImportFormatSchema>;
export type ContentImportTemplate = z.infer<typeof ContentImportTemplateSchema>;
export type ContentImportTableFormat = z.infer<typeof ContentImportTableFormatSchema>;

export const ContentImportResultSchema = z.object({
  added: z.array(Row.extend({ doc: Doc })),
  changed: z.array(Row.extend({ before: Doc, after: Doc })),
  unchanged: z.array(Row),
  errors: z.array(z.object({
    row: RowNumber,
    column: z.string().optional(),
    message: z.string(),
    code: z.enum(['kind', 'document', 'duplicate', 'unknown_id', 'field', 'invalid_value', 'broken_ref']),
    ref: z.string().optional(),
  })),
  images: z.array(RowNumber).optional(),
  audio: z.array(z.object({ row: RowNumber, text: z.string() })).optional(),
});
export const ContentImportJobIdSchema = z.object({ jobId: UuidSchema });
export const ContentImportAcceptedSchema = z.object({
  drafts: z.array(z.string()),
  approvedMedia: z.array(z.string()).optional(),
  audio: z.array(z.object({ id: UuidSchema, text: z.string() })).optional(),
});
export const ContentImportJobSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('queued') }),
  z.object({ status: z.literal('running') }),
  z.object({ status: z.literal('ready'), result: ContentImportResultSchema }),
  z.object({
    status: z.literal('failed'),
    error: z.enum(['invalid_utf8', 'invalid_json', 'invalid_shape', 'too_many_rows', 'read_failed',
      'invalid_csv', 'invalid_xlsx', 'invalid_zip', 'zip_unsafe_path', 'zip_limit', 'zip_file_type',
      'zip_invalid_image', 'zip_invalid_wav', 'import_expired',
      'invalid_docx', 'invalid_pdf', 'empty_text', 'text_too_long', 'ai_unavailable', 'ai_invalid_output']),
    detail: z.string().optional(),
  }),
  z.object({ status: z.literal('accepted'), result: ContentImportAcceptedSchema }),
]);
export const ContentImportAcceptSchema = z.object({
  rows: z.array(RowNumber).min(1).max(1000).refine((rows) => new Set(rows).size === rows.length),
}).strict();
export const ContentExportQuerySchema = z.object({
  unit: z.string().regex(/^(all|u[a-zA-Z0-9_-]+)$/).max(100),
  state: z.enum(['approved', 'current']),
}).strict();
export const ContentExportSchema = z.union([UnitPackSchema, ContentBundleSchema]);
export type ContentImportResult = z.infer<typeof ContentImportResultSchema>;
export type ContentImportJob = z.infer<typeof ContentImportJobSchema>;
export type ContentExportQuery = z.infer<typeof ContentExportQuerySchema>;

/**
 * Đề xuất của AI khi đọc tài liệu (Task 15). `doc` và `exercises` chưa được tin: pipeline nhập
 * kiểm lại từng mục bằng `schemaFor`/`draftSchemaFor` như mọi nguồn khác.
 * - `ref`: tên tạm do AI đặt cho mục mới, để bài học trong cùng đề xuất trỏ tới mục đó.
 * - `lessons`: bài học thêm vào cuối một unit có sẵn (`unitId`); thiếu `unitId` thì báo lỗi dòng.
 */
export const ImportProposalSchema = z.object({
  items: z.array(z.object({
    kind: ContentKindSchema,
    id: z.string().max(100).optional(),
    ref: z.string().max(100).optional(),
    doc: z.record(z.string(), z.unknown()),
  })).max(1000),
  lessons: z.array(z.object({
    unitId: z.string().max(100).optional(),
    title: z.string().max(200),
    titleEn: z.string().max(200).optional(),
    exercises: z.array(z.unknown()).max(200),
  })).max(100).optional(),
});
export type ImportProposal = z.infer<typeof ImportProposalSchema>;

// Khuôn trao đổi với LLM v2. Đề xuất sau khi đổi về các dòng vẫn qua pipeline xem trước.
const ModelRef = z.string().trim().min(1).max(100);
const WordDoc = CourseWordSchema.pick({ vi: true, en: true, note: true, noteEn: true })
  .extend({ vi: z.string().trim().min(1) }).passthrough();
const SentenceDoc = SentenceBankSchema.pick({
  level: true, topic: true, tokens: true, accepted: true, translation: true,
}).extend({ translation: z.string().trim().min(1) }).passthrough();
export const ContentImportModelOutputSchema = z.object({
  words: z.array(z.object({ ref: ModelRef, doc: WordDoc })).max(1000),
  sentences: z.array(z.object({ ref: ModelRef, doc: SentenceDoc })).max(1000),
  lessons: ImportProposalSchema.shape.lessons.unwrap().element.extend({
    unitId: ModelRef,
    exercises: z.array(ExerciseRefSchema).min(1).max(200),
  }).array().max(100).optional(),
}).superRefine((proposal, ctx) => {
  // Một phần dùng chung không gian ref cho từ và câu; ModelRef đã chuẩn hóa khoảng trắng.
  // Các phần độc lập vẫn được Gateway gắn tiền tố riêng trước khi gộp.
  const seen = new Set<string>();
  for (const kind of ['words', 'sentences'] as const) {
    proposal[kind].forEach(({ ref }, index) => {
      if (seen.has(ref)) {
        ctx.addIssue({ code: 'custom', path: [kind, index, 'ref'], message: 'Reference must be unique within the proposal.' });
      } else {
        seen.add(ref);
      }
    });
  }
});
