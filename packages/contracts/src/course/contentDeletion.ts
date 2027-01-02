import { z } from 'zod';

const entryId = z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/);

export const LessonDeleteParamsSchema = z.object({ id: entryId.max(40), lessonId: entryId });
export const ContentDeleteRequestSchema = z.object({ baseHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const ContentDeleteResultSchema = z.object({ removed: z.literal(true) });
export const ContentDeletionRefSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
});
export const ContentDeletionStatusSchema = z.object({
  item: z.boolean(),
  lessons: z.array(z.string()),
  reason: z.enum(['fixed', 'published', 'in_use']).optional(),
  blockedBy: z.array(ContentDeletionRefSchema).optional(),
});
export type ContentDeletionRef = z.infer<typeof ContentDeletionRefSchema>;
export type ContentDeletionStatus = z.infer<typeof ContentDeletionStatusSchema>;
