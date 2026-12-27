import { z } from 'zod';
import { ContentAudioEntrySchema } from './contentAudio.js';
import { DialectSchema } from './speech.js';

export const AdminAudioKindSchema = z.enum([
  'word', 'sentence', 'letter', 'rime', 'syllable', 'storyLine', 'passage', 'situation', 'dialogue',
]);

export const AdminAudioCoverageSchema = z.object({
  units: z.array(z.object({
    id: z.string(),
    title: z.string(),
    titleEn: z.string(),
    groups: z.array(z.object({
      kind: AdminAudioKindSchema,
      dialect: DialectSchema,
      total: z.number().int().nonnegative(),
      covered: z.number().int().nonnegative(),
      missing: z.array(z.string().min(1)),
    })),
  })),
});

export const AdminAudioQueueQuerySchema = z.object({
  offset: z.coerce.number().int().nonnegative().default(0),
}).strict();

const AdminAudioQueueItemSchema = ContentAudioEntrySchema.omit({ status: true, rejectReason: true });
export const AdminAudioQueueSchema = z.object({
  items: z.array(AdminAudioQueueItemSchema),
  nextOffset: z.number().int().positive().nullable(),
});

export type AdminAudioKind = z.infer<typeof AdminAudioKindSchema>;
export type AdminAudioCoverage = z.infer<typeof AdminAudioCoverageSchema>;
export type AdminAudioQueue = z.infer<typeof AdminAudioQueueSchema>;
export type AdminAudioQueueItem = z.infer<typeof AdminAudioQueueItemSchema>;
