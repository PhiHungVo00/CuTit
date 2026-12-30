import { z } from 'zod';
import { ToneIdSchema } from './schema.js';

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

const placementText = z.string().trim().min(1).max(500);
export const PlacementQuestionFieldsSchema = z.object({
  id,
  level: z.number().int().min(1).max(6),
  prompt: placementText,
  promptEn: placementText,
  options: z.array(placementText).min(2).max(10)
    .refine((options) => new Set(options.map((option) => option.normalize('NFC'))).size === options.length),
  answer: z.number().int().nonnegative().max(9),
  reviewed: z.boolean(),
});
export const placementAnswer = {
  check: ({ options, answer }: { options: string[]; answer: number }) => answer < options.length,
  issue: { path: ['answer'], message: 'Answer must point to an existing option' },
};
export const PlacementBankQuestionSchema = PlacementQuestionFieldsSchema.refine(placementAnswer.check, placementAnswer.issue);

const toneForm = z.object({ vi: label, en: label });
export const ToneSetFieldsSchema = z.object({
  id,
  base: label,
  forms: z.object({
    ngang: toneForm.optional(), huyen: toneForm.optional(), sac: toneForm.optional(),
    hoi: toneForm.optional(), nga: toneForm.optional(), nang: toneForm.optional(),
  }).strict().refine((forms) => {
    const words = Object.values(forms).map((form) => form.vi.normalize('NFC'));
    return words.length >= 2 && new Set(words).size === words.length;
  }, 'Provide at least two distinct forms'),
  reviewed: z.boolean(),
});

/** Giới hạn theo thông điệp, gồm cả các dòng hướng dẫn trong một mục. */
export const APP_PAGE_MESSAGE_MAX_LENGTH = 4000;
/** Các khóa topic của hướng dẫn có tên mục ở dòng đầu, mỗi bước ở một dòng sau đó. */
export const APP_GUIDE_TOPIC_PREFIX = 'topic';
const pageMessages = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/), z.string().trim().min(1).max(APP_PAGE_MESSAGE_MAX_LENGTH))
  .refine((messages) => Object.keys(messages).length >= 1 && Object.keys(messages).length <= 100)
  .superRefine((messages, ctx) => {
    for (const [key, text] of Object.entries(messages)) {
      if (key.startsWith(APP_GUIDE_TOPIC_PREFIX) && text.split(/\r?\n/).filter((line) => line.trim()).length < 2) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Write a topic title and at least one step on separate lines' });
      }
    }
  });

export const LEGACY_APP_PAGE_IDS = ['page-terms', 'page-privacy', 'page-guide', 'page-help'] as const;
export const EXTRA_APP_PAGE_IDS = ['page-account-locked', 'page-delete-account'] as const;
export const LegacyAppPageIdSchema = z.enum(LEGACY_APP_PAGE_IDS);
export const ExtraAppPageIdSchema = z.enum(EXTRA_APP_PAGE_IDS);
export const AppPageIdSchema = z.enum([...LEGACY_APP_PAGE_IDS, ...EXTRA_APP_PAGE_IDS]);
export const AppPageSchema = z.object({
  id: AppPageIdSchema,
  vi: pageMessages,
  en: pageMessages,
  baseHash: z.string().regex(/^[a-f0-9]{16}$/).optional(),
  reviewed: z.boolean(),
});
export const LegacyAppPageSchema = AppPageSchema.extend({ id: LegacyAppPageIdSchema });
export const ExtraAppPageSchema = AppPageSchema.extend({ id: ExtraAppPageIdSchema });

const deprecatedIdList = z.array(id);
export const DeprecatedLearnerIdsSchema = z.object({
  roleplayScenarios: deprecatedIdList.optional(),
  cultureCards: deprecatedIdList.optional(),
  honorificPairs: deprecatedIdList.optional(),
  dialectEntries: deprecatedIdList.optional(),
  toneSets: deprecatedIdList.optional(),
});

function publishedItems<T extends { id: string; reviewed: boolean }>(schema: z.ZodType<T>) {
  return z.array(schema).refine((items) => items.every((item) => item.reviewed)
    && new Set(items.map((item) => item.id)).size === items.length);
}

export const PITCH_CONTOUR_MIN_POINTS = 6;
export const PITCH_CONTOUR_MAX_POINTS = 40;
export const PITCH_CONTOUR_MIN_SEMITONE = -24;
export const PITCH_CONTOUR_MAX_SEMITONE = 24;

const pitchText = z.string().trim().min(1).max(300);
export const PitchReferenceSchema = z.object({
  id: ToneIdSchema,
  name: label,
  mark: label,
  syllable: label,
  meaning: label,
  description: pitchText,
  nameEn: label,
  markEn: label,
  meaningEn: label,
  descriptionEn: pitchText,
  contour: z.array(z.number().finite().min(PITCH_CONTOUR_MIN_SEMITONE).max(PITCH_CONTOUR_MAX_SEMITONE))
    .min(PITCH_CONTOUR_MIN_POINTS)
    .max(PITCH_CONTOUR_MAX_POINTS),
  reviewed: z.boolean(),
});

export const PublishedHonorificPairsSchema = publishedItems(HonorificPairSchema);
export const PublishedDialectEntriesSchema = publishedItems(DialectEntrySchema);
export const PublishedToneSetsSchema = publishedItems(ToneSetFieldsSchema);
export const PublishedPitchReferencesSchema = publishedItems(PitchReferenceSchema);
export const PublishedAppPagesSchema = publishedItems(AppPageSchema);
export const PublishedLegacyAppPagesSchema = publishedItems(LegacyAppPageSchema);
export const PublishedExtraAppPagesSchema = publishedItems(ExtraAppPageSchema);
