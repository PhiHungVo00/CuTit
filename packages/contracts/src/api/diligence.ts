import { z } from 'zod';
import { UuidSchema } from './wire-formats.js';

export const DILIGENCE_POLICY = 'friends-together-v1' as const;
export const MAX_STREAK_PAIRS = 5;
const id = UuidSchema;
export const DiligenceReady = z.object({
  active: z.boolean(), incomingIds: z.array(id),
  // Chỉ trả khi yêu cầu danh sách: tối đa 5 cặp đang hoạt động + 5 lời mời mình đã gửi.
  pairIds: z.array(id).max(2 * MAX_STREAK_PAIRS).optional()
}).strict();
export const DiligencePair = z.object({ friendshipId: id }).strict();
export const DiligenceChoice = DiligencePair.extend({
  action: z.enum(['invite', 'accept', 'end']), revision: id.nullable(), policy: z.literal(DILIGENCE_POLICY)
}).strict();
export const DiligencePairState = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('empty') }).strict(),
  z.object({ mode: z.enum(['outgoing', 'incoming', 'closed']), revision: id }).strict(),
  z.object({
    mode: z.literal('active'), revision: id, days: z.number().int().nonnegative(),
    selfToday: z.boolean(), peerToday: z.boolean()
  }).strict()
]).nullable();
export const DiligenceBegin = z.object({
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  target: z.string().min(1).max(80),
  dialect: z.enum(['north', 'central', 'south'])
}).strict();
export const DiligenceRun = z.object({ run: id }).strict().nullable();
export const DiligenceFinish = z.object({
  run: id,
  answers: z.array(z.union([
    z.string().min(1).max(256), z.array(z.number().int().min(0).max(31)).min(1).max(32)
  ])).min(1).max(32)
}).strict();
export const DiligenceResult = z.object({ recorded: z.boolean() }).strict();
export type ShareChoice = z.infer<typeof DiligenceChoice>;
export type BeginRun = z.infer<typeof DiligenceBegin>;
export type FinishRun = z.infer<typeof DiligenceFinish>;
export type PairState = z.infer<typeof DiligencePairState>;
