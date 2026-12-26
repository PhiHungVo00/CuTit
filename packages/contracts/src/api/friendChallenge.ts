import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './wire-formats.js';

/** Vòng riêng tư theo cặp. Không có trường đáp án đúng hoặc XP ở API. */
export const CHALLENGE_LENGTH = 5;
export const CHALLENGE_CHOICES = 4;
const roundId = UuidSchema;
const question = z.object({
  prompt: z.string().min(1).max(120),
  options: z.array(z.string().min(1).max(120)).length(CHALLENGE_CHOICES)
}).strict();
const common = {
  friendshipId: UuidSchema,
  roundId,
  version: z.number().int().positive(),
  expiresAt: IsoDateTimeSchema
};
const score = z.number().int().min(0).max(CHALLENGE_LENGTH);

export const FriendChallengeSchema = z.discriminatedUnion('state', [
  z.object({ ...common, state: z.literal('incoming') }).strict(),
  z.object({ ...common, state: z.literal('outgoing') }).strict(),
  z.object({ ...common, state: z.literal('closed') }).strict(),
  z.object({ ...common, state: z.literal('play'), questions: z.array(question).length(CHALLENGE_LENGTH) }).strict(),
  z.object({ ...common, state: z.literal('waiting') }).strict(),
  z.object({ ...common, state: z.literal('result'), mine: score, theirs: score }).strict()
]);
export const FriendChallengesSchema = z.object({ rounds: z.array(FriendChallengeSchema) }).strict();
export const ChallengeFriendParams = z.object({ friendshipId: UuidSchema }).strict();
export const FriendChallengeActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite') }).strict(),
  z.object({ action: z.literal('accept'), roundId }).strict(),
  z.object({ action: z.literal('decline'), roundId }).strict(),
  z.object({ action: z.literal('submit'), roundId,
    answers: z.array(z.number().int().min(0).lt(CHALLENGE_CHOICES)).length(CHALLENGE_LENGTH)
  }).strict()
]);
export type FriendChallenge = z.infer<typeof FriendChallengeSchema>;
export type FriendChallengeAction = z.infer<typeof FriendChallengeActionSchema>;
