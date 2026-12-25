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
