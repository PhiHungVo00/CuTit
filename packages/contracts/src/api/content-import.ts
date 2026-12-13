import { z } from 'zod';
import { ContentBundleSchema, UnitPackSchema } from '../course/bundle.js';
import { ContentKindSchema } from './content.js';

// Subpath quản trị riêng để schema nhập/xuất không nằm trong gói ứng dụng học.
const RowNumber = z.number().int().min(1).max(1000);
const Doc = z.record(z.unknown());
const Row = z.object({ row: RowNumber, id: z.string(), kind: ContentKindSchema });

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
});
export const ContentImportJobIdSchema = z.object({ jobId: z.string().uuid() });
export const ContentImportAcceptedSchema = z.object({ drafts: z.array(z.string()) });
export const ContentImportJobSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('queued') }),
  z.object({ status: z.literal('running') }),
  z.object({ status: z.literal('ready'), result: ContentImportResultSchema }),
  z.object({ status: z.literal('failed'), error: z.enum(['invalid_utf8', 'invalid_json', 'invalid_shape', 'too_many_rows', 'read_failed']) }),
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
