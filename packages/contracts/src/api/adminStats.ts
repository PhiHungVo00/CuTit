import { z } from 'zod';
import { IsoDateTimeSchema } from './wire-formats.js';

const Count = z.number().int().nonnegative().safe();
const Amount = z.number().finite().nonnegative();
const Storage = z.object({ usedBytes: Count.nullable(), limitBytes: Amount.positive() });

export const AdminStatsSchema = z.object({
  generatedAt: IsoDateTimeSchema,
  placement: z.object({
    started: Count,
    completed: Count,
    levels: z.tuple([Count, Count, Count, Count, Count, Count]),
    unknownLevel: Count
  }),
  diligence: z.object({ invited: Count, accepted: Count, completedRuns: Count }),
  challenges: z.object({ rounds: Count, completed: Count, expired: Count }),
  events: z.object({
    registrations: Count,
    completed: Count,
    byState: z.object({
      draft: Count, pending: Count, approved: Count, scheduled: Count,
      live: Count, finalized: Count, cancelled: Count
    }).optional()
  }),
  turn: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    relaySeconds: Count,
    estimatedGb: Amount,
    budgetGb: Amount.positive()
  }),
  storage: z.object({ chat: Storage, feedback: Storage, content: Storage }),
  sessions: z.object({ total: Count, unlinked: Count, google: Count, password: Count, email: Count }),
  accounts7d: z.object({
    guestsCreated: Count,
    registrations: Count,
    passwordSignIns: Count,
    passwordSignInFailures: Count,
    recoverySuccesses: Count,
    recoveryFailures: Count,
    googleIdentitiesUsed: Count,
    emailCodesSent: Count,
    emailCodeFailures: Count,
    emailLinks: Count,
    emailPasswordResets: Count,
    emailPasswordResetFailures: Count,
    exports: Count,
    deletionRequests: Count,
    immediateDeletions: Count,
    restoreRequests: Count
  }).optional(),
  friends: z.object({
    requests7d: Count,
    accepted7d: Count,
    declined7d: Count,
    inviteCodesCreated7d: Count,
    inviteCodesAccepted7d: Count,
    activeInviteCodes: Count,
    weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    activeWeeklyGoals: Count,
    completedWeeklyGoals: Count
  }).optional(),
  challengePool: z.object({ releaseVersion: Count.nullable(), eligibleWords: Count }).optional(),
  warnings: z.array(z.object({
    metric: z.enum(['aiTurns', 'llm', 'stt', 'vision', 'live', 'mail', 'turn', 'chat', 'feedback', 'content']),
    usedPct: Amount,
    thresholdPct: Amount.positive().max(100)
  }))
});

export type AdminStats = z.infer<typeof AdminStatsSchema>;
