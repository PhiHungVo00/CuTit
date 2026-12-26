import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const label = z.string().trim().min(1).max(160);
const tasks = z.array(z.string().trim().min(1).max(300)).min(1).max(10);

export const RoleplayScenarioFieldsSchema = z.object({
  id,
  title: label,
  titleEn: label,
  location: label,
  locationEn: label,
  targetDialect: z.enum(['all', 'north', 'central', 'south']),
  tasks,
  tasksEn: tasks,
  unit: id.optional(),
  reviewed: z.boolean().optional(),
});

export const matchingTasks = {
  check: ({ tasks, tasksEn }: { tasks: string[]; tasksEn: string[] }) => tasks.length === tasksEn.length,
  issue: { path: ['tasksEn'], message: 'tasks and tasksEn must have the same length' },
};

export const RoleplayScenarioSchema = RoleplayScenarioFieldsSchema.refine(matchingTasks.check, matchingTasks.issue);

export const CultureCardSchema = z.object({
  id,
  title: label,
  titleEn: label,
  category: label,
  categoryEn: label,
  content: z.string().trim().min(1).max(3000),
  contentEn: z.string().trim().min(1).max(3000),
  reviewed: z.boolean(),
});

export const PublishedRoleplayScenariosSchema = z.array(RoleplayScenarioSchema)
  .refine((items) => items.every((item) => item.reviewed === true));
export const PublishedCultureCardsSchema = z.array(CultureCardSchema)
  .refine((items) => items.every((item) => item.reviewed));

export const HonorificPairSchema = z.object({
  id,
  relation: z.enum(['kin', 'social', 'teacher_student', 'stranger', 'work', 'civic', 'traditional']),
  category: label,
  relationName: label,
  speakerAge: z.number().int().min(0).max(150),
  listenerAge: z.number().int().min(0).max(150),
  speaker: label,
  listener: label,
  politeParticle: z.string().trim().max(160),
  ageRelationText: label,
  contextLevelText: label,
  example: z.string().trim().min(1).max(3000),
  explanation: z.string().trim().min(1).max(3000),
  wisdom: z.string().trim().min(1).max(3000),
  relationNameEn: label.optional(),
  explanationEn: z.string().trim().min(1).max(3000).optional(),
  wisdomEn: z.string().trim().min(1).max(3000).optional(),
  listenerGender: z.enum(['male', 'female', 'neutral']).optional(),
  speakerGender: z.enum(['male', 'female']).optional(),
  reviewed: z.boolean(),
});

export const DialectEntrySchema = z.object({
  id,
  north: label,
  central: label,
  south: label,
  meaning: label,
  reviewed: z.boolean(),
});

const pageMessages = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/), z.string().trim().min(1).max(4000))
  .refine((messages) => Object.keys(messages).length >= 1 && Object.keys(messages).length <= 100);

export const AppPageIdSchema = z.enum(['page-terms', 'page-privacy', 'page-guide', 'page-help']);
export const AppPageSchema = z.object({
  id: AppPageIdSchema,
  vi: pageMessages,
  en: pageMessages,
  baseHash: z.string().regex(/^[a-f0-9]{16}$/).optional(),
  reviewed: z.boolean(),
});

const deprecatedIdList = z.array(id);
export const DeprecatedLearnerIdsSchema = z.object({
  roleplayScenarios: deprecatedIdList.optional(),
  cultureCards: deprecatedIdList.optional(),
  honorificPairs: deprecatedIdList.optional(),
  dialectEntries: deprecatedIdList.optional(),
});

function publishedItems<T extends { id: string; reviewed: boolean }>(schema: z.ZodType<T>) {
  return z.array(schema).refine((items) => items.every((item) => item.reviewed)
    && new Set(items.map((item) => item.id)).size === items.length);
}

export const PublishedHonorificPairsSchema = publishedItems(HonorificPairSchema);
export const PublishedDialectEntriesSchema = publishedItems(DialectEntrySchema);
export const PublishedAppPagesSchema = publishedItems(AppPageSchema);
