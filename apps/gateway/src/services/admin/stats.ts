import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { CALL_LIMITS } from '@vietlearning/contracts/api';
import { AdminStatsSchema, type AdminStats } from '@vietlearning/contracts/api/adminStats';
import type { GatewayConfig } from '../../config.js';
import { schema, type Db } from '../../db/client.js';
import { respond } from '../../lib/validate.js';
import { quotaDay } from '../../pipeline/QuotaStore.js';
import type { BlobStore } from '../blob/BlobStore.js';
import { RELAY_MB_PER_SEC } from '../calls/budget.js';
import { weekStartOf } from '../social/friends.js';
import type { RuntimeSettingsSnapshot } from './runtimeSettings.js';

const MIB = 1024 ** 2;
const TURN_WARNING_PCT = 70;

type StatsConfig = Pick<GatewayConfig,
  'TURN_MONTHLY_BUDGET_GB' | 'CHAT_BLOB_TOTAL_CAP_MB' | 'BLOB_TOTAL_CAP_MB' |
  'CONTENT_BLOB_CAP_MB' | 'QUOTA_ALERT_PCT' | 'MAIL_PROVIDER'
>;

const countWhere = (predicate: SQL) => sql<number>`count(*) filter (where ${predicate})`.mapWith(Number);
const DAY_MS = 86_400_000;

// Cùng quy tắc với pinQuestions. Chỉ đếm, kể cả khi pool chưa đủ để mở một vòng.
function eligibleWordCount(words: unknown): number {
  if (!Array.isArray(words)) return 0;
  const counts = new Map<string, number>();
  const candidates: [string, string][] = [];
  const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ');
  for (const entry of words) {
    if (entry?.reviewed !== true || typeof entry.vi !== 'string' || typeof entry.en !== 'string') continue;
    const vi = normalize(entry.vi);
    const en = normalize(entry.en);
    if (!vi || vi.length > 120 || !en || en.length > 120) continue;
    const keys: [string, string] = [`vi:${vi.toLowerCase()}`, `en:${en.toLowerCase()}`];
    candidates.push(keys);
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return candidates.filter(([vi, en]) => counts.get(vi) === 1 && counts.get(en) === 1).length;
}

export async function loadAdminStats(
  db: Db,
  blob: Pick<BlobStore, 'totalBytes'>,
  config: StatsConfig,
  limits: RuntimeSettingsSnapshot['effective'],
  now: Date
): Promise<AdminStats> {
  const {
    placementSessions: placement, diligencePairs: pairs, diligenceRuns: runs, friendChallenges: challenges,
    privateEvents, privateEventEntries: entries, refreshTokens: tokens, users, identities,
    callParticipants: participants, calls, chatAttachments, aiGlobalUsage: usage,
    auditEvents: audit, friendRequests, friendInvites, friendships, dailyActivity, contentReleases
  } = schema;
  const day = quotaDay(now);
  const since = new Date(now.getTime() - 7 * DAY_MS);
  const recent = (field: typeof audit.createdAt | typeof identities.lastUsedAt |
    typeof friendRequests.createdAt | typeof friendRequests.resolvedAt) => and(gte(field, since), lte(field, now))!;
  const weekStart = weekStartOf(day);
  const weekEnd = new Date(Date.parse(weekStart) + 6 * DAY_MS).toISOString().slice(0, 10);
  const auditTypes = [
    'auth.guest_created', 'auth.register', 'auth.signin', 'auth.recover', 'auth.email_code_sent',
    'auth.email_code_failed', 'auth.identity_linked', 'auth.password_reset', 'account.exported',
    'account.deletion_scheduled', 'account.deleted', 'account.restored'
  ];
  const event = (type: string, outcome = 'success', meta?: SQL) =>
    countWhere(and(eq(audit.type, type), eq(audit.outcome, outcome), meta)!);
  const provider = (name: string) => sql`${audit.metadata}->>'provider' = ${name}`;
  const minutes = (member: typeof friendships.userA | typeof friendships.userB) => sql`(
    select coalesce(sum(${dailyActivity.seconds}), 0) / 60
    from ${dailyActivity}
    where ${dailyActivity.userId} = ${member}
      and ${dailyActivity.day} between ${weekStart} and ${weekEnd}
  )`;
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const completedPlacement = isNotNull(placement.finishedAt);
  const levelCount = (level: number) => countWhere(sql`${completedPlacement} and ${eq(placement.estimateLevel, level)}`);
  const families = (predicate: SQL) => sql<number>`count(distinct ${tokens.familyId}) filter (where ${predicate})`.mapWith(Number);
  const blobBytes = (prefix: string) => blob.totalBytes(prefix).catch(() => null);
  const published = eq(privateEvents.state, 'published');

  const [
    [placementCounts], [pairCounts], [runCounts], [challengeCounts], [eventCounts], [eventStates],
    [turnCounts], [sessionCounts], [chatBytes], usageRows, feedbackBytes, contentBytes,
    [accountEvents], [googleUsed], [requests], [inviteCodes], [codeEvents], [goals], [release]
  ] = await Promise.all([
    db.select({
      started: count(),
      completed: countWhere(completedPlacement),
      level1: levelCount(1), level2: levelCount(2), level3: levelCount(3),
      level4: levelCount(4), level5: levelCount(5), level6: levelCount(6)
    }).from(placement),
    db.select({
      invited: countWhere(isNull(pairs.acceptedAt)),
      accepted: countWhere(isNotNull(pairs.acceptedAt))
    }).from(pairs),
    db.select({ completedRuns: count() }).from(runs).where(isNotNull(runs.completedAt)),
    db.select({
      rounds: count(),
      completed: countWhere(sql`${isNotNull(challenges.scoreA)} and ${isNotNull(challenges.scoreB)}`),
      expired: countWhere(lte(challenges.expiresAt, now))
    }).from(challenges),
    db.select({ registrations: count(), completed: countWhere(isNotNull(entries.score)) })
      .from(entries).where(eq(entries.withdrawn, false)),
    db.select({
      draft: countWhere(eq(privateEvents.state, 'draft')),
      pending: countWhere(eq(privateEvents.state, 'pending')),
      approved: countWhere(eq(privateEvents.state, 'approved')),
      scheduled: countWhere(and(published, gt(privateEvents.startsAt, now))!),
      live: countWhere(and(published, lte(privateEvents.startsAt, now), gt(privateEvents.endsAt, now))!),
      finalized: countWhere(and(published, lte(privateEvents.endsAt, now))!),
      cancelled: countWhere(eq(privateEvents.state, 'cancelled'))
    }).from(privateEvents),
    // Cùng cách phân bổ cuộc gọi qua ranh giới kỳ và ước tính băng thông với TurnBudget.
    db.select({
      seconds: sql<number>`coalesce(sum(${participants.relaySeconds}), 0)`.mapWith(Number),
      mb: sql<number>`coalesce(sum(${participants.relaySeconds} * case when ${calls.kind} = 'video'
        then ${RELAY_MB_PER_SEC.video}::numeric else ${RELAY_MB_PER_SEC.voice}::numeric end), 0)`.mapWith(Number)
    }).from(participants).innerJoin(calls, eq(calls.id, participants.callId))
      .where(and(
        lte(participants.joinedAt, now),
        sql`coalesce(${participants.leftAt}, ${participants.joinedAt} + ${CALL_LIMITS.staleCallHours}::int * interval '1 hour')
          >= ${monthStart.toISOString()}::timestamptz`
      )),
    db.select({
      total: sql<number>`count(distinct ${tokens.familyId})`.mapWith(Number),
      unlinked: families(isNull(identities.provider)),
      google: families(eq(identities.provider, 'google')),
      password: families(eq(identities.provider, 'password')),
      email: families(eq(identities.provider, 'email'))
    }).from(tokens).innerJoin(users, eq(users.id, tokens.userId)).leftJoin(identities, eq(identities.userId, users.id))
      .where(and(
        gt(tokens.expiresAt, now), isNull(tokens.revokedAt),
        isNull(users.lockedAt), isNull(users.deletedAt), isNull(users.deleteAt)
      )),
    // Trần chat dùng tổng bản ghi chưa dọn. Hai kho còn lại áp trần theo dung lượng thực trong BlobStore.
    db.select({ n: sql<number>`coalesce(sum(${chatAttachments.bytes}), 0)`.mapWith(Number) })
      .from(chatAttachments).where(isNull(chatAttachments.purgedAt)),
    db.select({ capability: usage.capability, units: usage.units }).from(usage).where(eq(usage.usageDay, day)),
    blobBytes('feedback/'),
    blobBytes('content/'),
    db.select({
      guestsCreated: event('auth.guest_created'),
      registrations: event('auth.register'),
      passwordSignIns: event('auth.signin', 'success', provider('password')),
      passwordSignInFailures: event('auth.signin', 'failure', provider('password')),
      recoverySuccesses: event('auth.recover'),
      recoveryFailures: event('auth.recover', 'failure'),
      emailCodesSent: event('auth.email_code_sent'),
      emailCodeFailures: countWhere(and(eq(audit.type, 'auth.email_code_failed'), inArray(audit.outcome, ['failure', 'blocked']))!),
      emailLinks: event('auth.identity_linked', 'success', provider('email')),
      emailPasswordResets: event('auth.password_reset', 'success', sql`${audit.metadata}->>'method' = 'email'`),
      emailPasswordResetFailures: event('auth.password_reset', 'failure', sql`${audit.metadata}->>'method' = 'email'`),
      exports: event('account.exported'),
      deletionRequests: event('account.deletion_scheduled'),
      immediateDeletions: event('account.deleted'),
      restoreRequests: event('account.restored')
    }).from(audit).where(and(inArray(audit.type, auditTypes), recent(audit.createdAt))),
    db.select({ googleIdentitiesUsed: count() }).from(identities)
      .where(and(eq(identities.provider, 'google'), recent(identities.lastUsedAt))),
    db.select({
      requests7d: countWhere(recent(friendRequests.createdAt)),
      accepted7d: countWhere(and(eq(friendRequests.status, 'accepted'), recent(friendRequests.resolvedAt))!),
      declined7d: countWhere(and(eq(friendRequests.status, 'declined'), recent(friendRequests.resolvedAt))!)
    }).from(friendRequests).where(sql`${recent(friendRequests.createdAt)} or ${recent(friendRequests.resolvedAt)}`),
    db.select({ activeInviteCodes: count() }).from(friendInvites).where(gt(friendInvites.expiresAt, now)),
    db.select({
      inviteCodesCreated7d: event('friends.invite_created'),
      inviteCodesAccepted7d: event('friends.invite_accepted')
    }).from(audit).where(and(inArray(audit.type, ['friends.invite_created', 'friends.invite_accepted']), recent(audit.createdAt))),
    db.select({
      activeWeeklyGoals: count(),
      completedWeeklyGoals: countWhere(sql`${minutes(friendships.userA)} + ${minutes(friendships.userB)} >= ${friendships.goalMinutes}`)
    }).from(friendships).where(eq(friendships.questActive, true)),
    db.select({ version: contentReleases.version, words: sql<unknown>`${contentReleases.snapshot}->'words'` })
      .from(contentReleases).orderBy(desc(contentReleases.version)).limit(1)
  ]);

  const levels: AdminStats['placement']['levels'] = [
    placementCounts!.level1, placementCounts!.level2, placementCounts!.level3,
    placementCounts!.level4, placementCounts!.level5, placementCounts!.level6
  ];
  const turn = {
    month: monthStart.toISOString().slice(0, 7),
    relaySeconds: turnCounts!.seconds,
    estimatedGb: turnCounts!.mb / 1000,
    budgetGb: config.TURN_MONTHLY_BUDGET_GB
  };
  const storage = {
    chat: { usedBytes: chatBytes!.n, limitBytes: config.CHAT_BLOB_TOTAL_CAP_MB * MIB },
    feedback: { usedBytes: feedbackBytes, limitBytes: config.BLOB_TOTAL_CAP_MB * MIB },
    content: { usedBytes: contentBytes, limitBytes: config.CONTENT_BLOB_CAP_MB * MIB }
  };
  const warnings: AdminStats['warnings'] = [];
  const addWarning = (metric: AdminStats['warnings'][number]['metric'], used: number | null, limit: number, threshold = config.QUOTA_ALERT_PCT) => {
    if (used === null || limit <= 0) return;
    const usedPct = used / limit * 100;
    if (usedPct >= threshold) warnings.push({ metric, usedPct, thresholdPct: usedPct >= 100 ? 100 : threshold });
  };
  const usedToday = new Map(usageRows.map((row) => [row.capability, row.units]));
  addWarning('aiTurns', usedToday.get('turn') ?? 0, limits.GLOBAL_MAX_TURNS_PER_DAY);
  addWarning('llm', usedToday.get('llm') ?? 0, limits.GLOBAL_MAX_LLM_TOKENS_PER_DAY);
  addWarning('stt', usedToday.get('stt') ?? 0, limits.GLOBAL_MAX_STT_SECONDS_PER_DAY);
  addWarning('vision', usedToday.get('vision') ?? 0, limits.GLOBAL_MAX_VISION_PER_DAY);
  addWarning('live', usedToday.get('live') ?? 0, limits.GLOBAL_MAX_LIVE_SECONDS_PER_DAY);
  if (config.MAIL_PROVIDER !== 'none') addWarning('mail', usedToday.get('mail') ?? 0, limits.MAIL_DAILY_CAP);
  addWarning('turn', turn.estimatedGb, turn.budgetGb, TURN_WARNING_PCT);
  for (const metric of ['chat', 'feedback', 'content'] as const) {
    addWarning(metric, storage[metric].usedBytes, storage[metric].limitBytes);
  }

  return respond(AdminStatsSchema, {
    generatedAt: now.toISOString(),
    placement: {
      started: placementCounts!.started,
      completed: placementCounts!.completed,
      levels,
      unknownLevel: placementCounts!.completed - levels.reduce((sum, n) => sum + n, 0)
    },
    diligence: { ...pairCounts!, ...runCounts! },
    challenges: challengeCounts!,
    events: { ...eventCounts!, byState: eventStates! },
    turn,
    storage,
    sessions: sessionCounts!,
    accounts7d: { ...accountEvents!, ...googleUsed! },
    friends: { ...requests!, ...inviteCodes!, ...codeEvents!, ...goals!, weekStart },
    challengePool: { releaseVersion: release?.version ?? null, eligibleWords: eligibleWordCount(release?.words) },
    warnings
  });
}
