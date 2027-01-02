import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './wire-formats.js';
import { CHALLENGE_CHOICES, CHALLENGE_LENGTH } from './friendChallenge.js';

const base = {
  title: z.string().trim().min(1).max(60),
  startsAt: IsoDateTimeSchema,
  endsAt: IsoDateTimeSchema,
  version: z.number().int().positive()
};
const id = UuidSchema;
// Số dòng bảng điểm tối đa (dùng chung V1/V2/V3)
export const EVENT_BOARD_LIMIT = 100;
const score = z.number().int().min(0).max(CHALLENGE_LENGTH);
const index = z.number().int().min(0).lt(CHALLENGE_CHOICES);
const question = z.object({ prompt: z.string(), options: z.array(z.string()).length(CHALLENGE_CHOICES) }).strict();
export const EventId = z.object({ id }).strict();
export const EventDraftSchema = z.object(base).strict();
export const EventDraftUpdateSchema = EventDraftSchema.omit({ version: true });
export const EventRejectionReasonSchema = z.string().trim().min(1).max(500);
export const EventRejectSchema = z.object({ reason: EventRejectionReasonSchema }).strict();
export const EventCancelSchema = z.object({ reason: EventRejectionReasonSchema }).strict();
export const EventReviewSchema = z.object({ action: z.enum(['submit', 'approve', 'publish']) }).strict();
export const AdminEventSchema = z.object({
  ...base, id, mine: z.boolean(),
  state: z.enum(['draft', 'pending', 'approved', 'scheduled', 'live', 'finalized']),
  questions: z.array(question.extend({ correct: index })).length(CHALLENGE_LENGTH)
}).strict();
export const AdminEventCancelResultSchema = z.object({
  id,
  state: z.literal('cancelled'),
  cancelledAt: IsoDateTimeSchema,
  cancelledReason: EventRejectionReasonSchema
}).strict();
export const AdminEventDeleteResultSchema = z.object({
  id,
  deleted: z.literal(true)
}).strict();
export const AdminEventsSchema = z.object({
  version: z.number().int().positive().nullable(), events: z.array(AdminEventSchema)
}).strict();
export const AdminManagedEventsSchema = AdminEventsSchema.extend({
  events: z.array(AdminEventSchema.extend({
    state: z.enum(['draft', 'pending', 'approved', 'scheduled', 'live', 'finalized', 'cancelled']),
    participation: z.object({
      registered: z.number().int().nonnegative(),
      completed: z.number().int().nonnegative()
    }).strict(),
    rejectionReason: EventRejectionReasonSchema.nullable(),
    cancelledAt: IsoDateTimeSchema.nullable().optional(),
    cancelledReason: EventRejectionReasonSchema.nullable().optional()
  }))
});
export const EventActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('join'), consent: z.literal(true) }).strict(),
  z.object({ action: z.literal('submit'), answers: z.array(index).length(CHALLENGE_LENGTH) }).strict(),
  z.object({ action: z.literal('withdraw') }).strict()
]);
export const eventRank = z.object({ alias: z.string().regex(/^[0-9a-f]{8}$/), score, rank: z.number().int().positive(), mine: z.boolean() }).strict();
export const LearnerEventSchema = z.discriminatedUnion('state', [
  z.object({ ...base, id, state: z.literal('invited') }).strict(),
  z.object({ ...base, id, state: z.literal('waiting') }).strict(),
  z.object({ ...base, id, state: z.literal('play'), questions: z.array(question).length(CHALLENGE_LENGTH) }).strict(),
  z.object({ ...base, id, state: z.literal('submitted') }).strict(),
  z.object({ ...base, id, state: z.literal('withdrawn') }).strict(),
  z.object({ ...base, id, state: z.literal('finalized'), standings: z.array(eventRank).max(EVENT_BOARD_LIMIT) }).strict()
]);
export const LearnerEventsSchema = z.object({ events: z.array(LearnerEventSchema) }).strict();
export type EventDraft = z.infer<typeof EventDraftSchema>;
export type EventDraftUpdate = z.infer<typeof EventDraftUpdateSchema>;
export type EventReject = z.infer<typeof EventRejectSchema>;
export type EventCancel = z.infer<typeof EventCancelSchema>;
export type EventTransition = z.infer<typeof EventReviewSchema>['action'];
export type AdminEvent = z.infer<typeof AdminEventSchema>;
export type AdminEventCancelResult = z.infer<typeof AdminEventCancelResultSchema>;
export type AdminEventDeleteResult = z.infer<typeof AdminEventDeleteResultSchema>;
export type AdminManagedEvents = z.infer<typeof AdminManagedEventsSchema>;
export type AdminManagedEvent = AdminManagedEvents['events'][number];
export type EventAction = z.infer<typeof EventActionSchema>;
export type LearnerEvent = z.infer<typeof LearnerEventSchema>;
