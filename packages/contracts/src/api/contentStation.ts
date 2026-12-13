import { z } from 'zod';

/**
 * Hợp đồng trạm dựng âm thanh (Task 14) — subpath riêng `./api/content-station` như
 * `./api/content-import`, để gói đầu của app người học không kéo theo các schema này.
 */

/** POST /admin/v1/content/stations — chỉ owner; mã gốc chỉ trả một lần ở phản hồi này. */
export const StationCreateRequestSchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const StationTokenSchema = z.string().regex(/^bct_st_[A-Za-z0-9_-]{43}$/);
const StationDialectSchema = z.enum(['north', 'central', 'south']);
export const StationEntrySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  createdAt: z.string().datetime(),
  lastUsedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
}).strict();
export const StationCreatedSchema = StationEntrySchema.extend({ token: StationTokenSchema }).strict();
export const StationListSchema = z.object({ items: z.array(StationEntrySchema) }).strict();
export const StationIdParamsSchema = z.object({ id: z.string().uuid() }).strict();
export type StationEntry = z.infer<typeof StationEntrySchema>;
export type StationCreated = z.infer<typeof StationCreatedSchema>;

/** POST /v1/station/jobs/claim — mỗi lần một văn bản, dù việc trong hàng chờ chứa nhiều văn bản. */
export const StationClaimResponseSchema = z.object({
  job: z.object({ id: z.string().uuid(), text: z.string().min(1), dialect: StationDialectSchema }).strict().nullable(),
}).strict();

/** POST /v1/station/jobs/:id/result (multipart): WAV kèm điểm tự kiểm của trạm. */
export const StationResultFieldsSchema = z.object({
  wer: z.coerce.number().min(0).max(10),
  needsHuman: z.enum(['true', 'false']).transform((value) => value === 'true'),
}).strict();
export type StationResultFields = z.infer<typeof StationResultFieldsSchema>;
export const StationResultResponseSchema = z.object({
  jobId: z.string().uuid(),
  audioId: z.string().uuid(),
  text: z.string(),
  dialect: StationDialectSchema,
  needsHuman: z.boolean(),
  jobStatus: z.enum(['queued', 'ready']),
}).strict();
export type StationResultResponse = z.infer<typeof StationResultResponseSchema>;
