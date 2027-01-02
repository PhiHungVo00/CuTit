import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './wire-formats.js';
import { DialectSchema } from './speech.js';

/** Thời gian chờ tối đa của nhà cung cấp, chưa gồm lưu âm thanh và trả kết quả. */
export const CONTENT_TTS_MAX_PROVIDER_MS = 120_000;

const AudioTextSchema = z.string().trim().min(1).max(500).transform((text) => text.normalize('NFC'));
const DialectTextSchema = z.object({ text: AudioTextSchema, dialect: DialectSchema }).strict();
export const ContentAudioQuerySchema = DialectTextSchema;
/** Tạo âm thanh ngay từ trang soạn bằng nhà cung cấp TTS của Gateway. */
export const ContentAudioSynthesizeSchema = DialectTextSchema;
export const ContentAudioUploadSchema = DialectTextSchema.extend({ origin: z.enum(['upload', 'record']) });
export const ContentAudioIdSchema = z.object({ id: UuidSchema });
export const ContentAudioEntrySchema = z.object({
  id: UuidSchema,
  text: AudioTextSchema,
  dialect: DialectSchema,
  key: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum(['draft', 'in_review', 'approved', 'rejected', 'superseded']),
  origin: z.enum(['seed', 'upload', 'record', 'worker']),
  createdAt: IsoDateTimeSchema,
  needsHuman: z.boolean(),
  canReview: z.boolean(),
  canDelete: z.boolean().optional(),
  rejectReason: z.string().nullable(),
});
export const ContentAudioDeleteResultSchema = z.object({ removed: z.literal(true) });
export const ContentAudioListSchema = z.object({ items: z.array(ContentAudioEntrySchema) });
export type ContentAudioEntry = z.infer<typeof ContentAudioEntrySchema>;
export type ContentAudioDeleteResult = z.infer<typeof ContentAudioDeleteResultSchema>;
export type ContentAudioQuery = z.input<typeof ContentAudioQuerySchema>;
export type ContentAudioUpload = z.input<typeof ContentAudioUploadSchema>;
export type ContentAudioSynthesize = z.input<typeof ContentAudioSynthesizeSchema>;
