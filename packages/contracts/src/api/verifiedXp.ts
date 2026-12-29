import { z } from 'zod';
import { UuidSchema } from './wire-formats.js';

/** Luôn cho phép rút đồng ý kể cả khi tạm ngưng tính điểm. */
export const DILIGENCE_POLICY = 'verified-xp-v2' as const;
const id = UuidSchema;
export const DiligenceState = z.object({
  mode: z.enum(['off', 'on', 'withdraw']),
  revision: id.nullable()
}).strict().nullable();
export const DiligenceChoice = z.object({
  share: z.boolean(),
  policy: z.literal(DILIGENCE_POLICY),
  revision: id.nullable()
}).strict();
export const DiligencePair = z.object({ friendshipId: id }).strict();
const totals = z.object({
  xp: z.number().int().nonnegative(), days: z.number().int().nonnegative()
}).strict();
export const DiligenceTotals = z.object({ self: totals, peer: totals }).strict().nullable();
export const DiligenceBegin = z.object({
  revision: id,
  kind: z.enum(['lesson', 'test']),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  target: z.string().min(1).max(80),
  dialect: z.enum(['north', 'central', 'south'])
}).strict();
// Kiểm tra lượt đã mở, không tạo lượt hoặc nhận điểm/đáp án.
export const DiligenceResume = DiligenceBegin.extend({ run: id }).strict();
export const DiligenceRun = z.object({ run: id }).strict().nullable();
export const DiligenceFinish = z.object({
  run: id,
  answers: z.array(z.union([
    z.string().min(1).max(256), z.array(z.number().int().min(0).max(31)).min(1).max(32),
    z.object({ story: z.array(z.string().min(1).max(256)).min(1).max(16) }).strict(), z.null()
  ])).min(1).max(32)
}).strict();
export const DiligenceResult = z.object({ xp: z.number().int().min(0).max(30) }).strict();
export type ShareChoice = z.infer<typeof DiligenceChoice>;
export type BeginRun = z.infer<typeof DiligenceBegin>;
export type ResumeRun = z.infer<typeof DiligenceResume>;
export type FinishRun = z.infer<typeof DiligenceFinish>;
export type ShareState = z.infer<typeof DiligenceState>;
export type PairTotals = z.infer<typeof DiligenceTotals>;

export const XpSpeechSlot = z.object({ run: id, slot: z.string().regex(/^(?:[0-9]|[12][0-9]|3[01])$/).transform(Number) }).strict();
